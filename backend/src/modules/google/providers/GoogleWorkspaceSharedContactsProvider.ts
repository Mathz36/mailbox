import { google, type admin_directory_v1 } from "googleapis";
import { AppError } from "../../../shared/errors/AppError.js";
import { slugify } from "../../../shared/utils/slugify.js";
import type { Contact } from "../../contacts/entities/Contact.js";
import type { Team } from "../../teams/entities/Team.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { WorkspaceSettingsRepository } from "../../settings/repositories/WorkspaceSettingsRepository.js";
import { withRateLimitRetry } from "../services/WorkspaceSyncQueue.js";
import type {
  GoogleContactsProvider,
  GoogleContactSyncResult,
  GoogleDirectoryContact
} from "./GoogleContactsProvider.js";
import {
  buildContactXml,
  entryHasEmail,
  extractLinkHref,
  parseSharedContactEntries,
  parseSharedContactEntry,
  toDirectoryContact,
  type SharedContactEntry
} from "./sharedContactsXml.js";

export { decodeXml, extractLinkHref, parseSharedContactEntries, parseSharedContactEntry } from "./sharedContactsXml.js";

const domainSharedContactsScope = "https://www.google.com/m8/feeds";
const directoryGroupScopes = [
  "https://www.googleapis.com/auth/admin.directory.group",
  "https://www.googleapis.com/auth/admin.directory.group.member"
];

export class GoogleWorkspaceSharedContactsProvider implements GoogleContactsProvider {
  constructor(
    private readonly syncLogRepository = new SyncLogRepository(),
    private readonly settingsRepository = new WorkspaceSettingsRepository()
  ) {}

  async listDirectoryContacts(): Promise<GoogleDirectoryContact[]> {
    const contacts: GoogleDirectoryContact[] = [];
    let nextUrl: string | undefined = `${this.feedUrl()}?max-results=1000`;

    while (nextUrl) {
      const xml = await this.request(nextUrl, { method: "GET" });
      const pageContacts = parseSharedContactEntries(xml)
        .map((entry) => toDirectoryContact(entry))
        .filter((contact): contact is GoogleDirectoryContact => contact !== undefined);
      contacts.push(...pageContacts);
      nextUrl = extractLinkHref(xml, "next");
    }

    return contacts;
  }

  async listTeamMemberEmails(team: Team): Promise<string[]> {
    if (isLocalOnlyTeam(team.name)) return [];

    const directory = this.directory();
    const groupEmail = this.groupEmail(team.googleGroupName ?? team.name);
    const emails: string[] = [];
    let pageToken: string | undefined;

    try {
      do {
        const response = await directory.members.list({
          groupKey: groupEmail,
          maxResults: 200,
          pageToken
        });
        emails.push(
          ...(response.data.members ?? [])
            .map((member) => member.email?.trim().toLowerCase())
            .filter((email): email is string => Boolean(email))
        );
        pageToken = response.data.nextPageToken ?? undefined;
      } while (pageToken);
    } catch (error) {
      if (this.isGoogleNotFound(error)) return [];
      throw this.wrapDirectoryError(error, `Nao foi possivel listar os membros do grupo ${groupEmail}`);
    }

    return [...new Set(emails)];
  }

  async contactExists(email: string): Promise<boolean> {
    return Boolean(await this.findContactByEmail(email));
  }

  async contactBelongsToGroup(contact: Contact, teamName: string): Promise<boolean> {
    if (isLocalOnlyTeam(teamName)) return true;

    const directory = this.directory();
    const groupEmail = this.groupEmail(teamName);

    try {
      await directory.members.get({ groupKey: groupEmail, memberKey: contact.email });
      return true;
    } catch (error) {
      if (this.isGoogleNotFound(error)) return false;
      throw this.wrapDirectoryError(
        error,
        `Nao foi possivel consultar ${contact.email} no grupo ${groupEmail}`
      );
    }
  }

  async syncContact(contact: Contact): Promise<GoogleContactSyncResult> {
    const existing = await this.findContactByEmail(contact.email);

    if (existing?.editUrl) {
      await this.request(existing.editUrl, {
        method: "PUT",
        headers: {
          "Content-Type": "application/atom+xml",
          "If-Match": "*"
        },
        body: buildContactXml(contact, existing.id)
      });

      await this.log("syncContact", `Contato compartilhado ${contact.displayName} atualizado no Workspace`, {
        contactId: contact.id,
        email: contact.email,
        domain: this.domain()
      });

      return { resourceName: existing.id };
    }

    const xml = await this.request(this.feedUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/atom+xml"
      },
      body: buildContactXml(contact)
    });
    const created = parseSharedContactEntry(xml);

    await this.log("syncContact", `Contato compartilhado ${contact.displayName} criado no Workspace`, {
      contactId: contact.id,
      email: contact.email,
      domain: this.domain()
    });

    return { resourceName: created.id };
  }

  async updateContact(previousContact: Contact, nextContact: Contact): Promise<GoogleContactSyncResult> {
    const existing = await this.findContactByEmail(previousContact.email);
    if (!existing?.editUrl) {
      throw new AppError("Contato nao encontrado no diretorio do Google Workspace", 409);
    }

    await this.request(existing.editUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "application/atom+xml",
        "If-Match": "*"
      },
      body: buildContactXml(nextContact, existing.id)
    });

    await this.log("updateContact", `Contato compartilhado ${nextContact.displayName} atualizado no Workspace`, {
      contactId: nextContact.id,
      previousEmail: previousContact.email,
      email: nextContact.email,
      domain: this.domain()
    });

    return { resourceName: existing.id };
  }

  async deleteContact(contact: Contact): Promise<void> {
    const existing = await this.findContactByEmail(contact.email);
    if (!existing?.editUrl) return;

    await this.request(existing.editUrl, {
      method: "DELETE",
      headers: { "If-Match": "*" }
    });

    await this.log("deleteContact", `Contato compartilhado ${contact.displayName} excluido do Workspace`, {
      contactId: contact.id,
      email: contact.email,
      domain: this.domain()
    });
  }

  async deleteContactStrict(contact: Contact): Promise<void> {
    const existing = await this.findContactByEmail(contact.email);
    if (!existing?.editUrl) {
      throw new AppError("Contato nao encontrado no diretorio do Google Workspace", 409);
    }

    await this.request(existing.editUrl, {
      method: "DELETE",
      headers: { "If-Match": "*" }
    });

    await this.log("deleteContact", `Contato compartilhado ${contact.displayName} excluido do Workspace`, {
      contactId: contact.id,
      email: contact.email,
      domain: this.domain()
    });
  }

  async teamGroupExists(team: Team): Promise<boolean> {
    if (isLocalOnlyTeam(team.name)) return false;

    const groupEmail = this.groupEmail(team.googleGroupName ?? team.name);
    try {
      await this.directory().groups.get({ groupKey: groupEmail });
      return true;
    } catch (error) {
      if (this.isGoogleNotFound(error)) return false;
      throw this.wrapDirectoryError(error, `Nao foi possivel consultar o grupo ${groupEmail}`);
    }
  }

  async syncTeamGroup(team: Team): Promise<void> {
    if (isLocalOnlyTeam(team.name)) return;

    const groupEmail = await this.ensureGroup(team.name);

    await this.log("syncTeamGroup", `Grupo ${groupEmail} sincronizado no Workspace`, {
      teamId: team.id,
      groupEmail,
      domain: this.domain()
    });
  }

  async deleteTeamGroup(team: Team): Promise<void> {
    if (isLocalOnlyTeam(team.name)) return;

    const groupEmail = this.groupEmail(team.googleGroupName ?? team.name);
    try {
      await this.directory().groups.delete({ groupKey: groupEmail });
    } catch (error) {
      if (this.isGoogleNotFound(error)) {
        throw new AppError(`Grupo ${groupEmail} nao encontrado no diretorio do Google Workspace`, 409);
      }
      throw this.wrapDirectoryError(error, `Nao foi possivel excluir o grupo ${groupEmail}`);
    }

    await this.log("deleteTeamGroup", `Grupo ${groupEmail} excluido do Workspace`, {
      teamId: team.id,
      groupEmail,
      domain: this.domain()
    });
  }

  async addContactToGroup(contact: Contact, teamName: string): Promise<void> {
    if (isLocalOnlyTeam(teamName)) return;

    const groupEmail = await this.ensureGroup(teamName);
    await this.ensureGroupMember(groupEmail, contact.email);

    await this.log("addContactToGroup", `Contato ${contact.displayName} adicionado ao grupo ${groupEmail}`, {
      contactId: contact.id,
      email: contact.email,
      groupEmail
    });
  }

  async removeContactFromGroup(contact: Contact, teamName: string): Promise<void> {
    if (isLocalOnlyTeam(teamName)) return;

    const groupEmail = this.groupEmail(teamName);
    await this.removeGroupMember(groupEmail, contact.email);

    await this.log("removeContactFromGroup", `Contato ${contact.displayName} removido do grupo ${groupEmail}`, {
      contactId: contact.id,
      email: contact.email,
      groupEmail
    });
  }

  private async findContactByEmail(email: string): Promise<SharedContactEntry | undefined> {
    let nextUrl: string | undefined = `${this.feedUrl()}?q=${encodeURIComponent(email)}&max-results=100`;
    let pagesVisited = 0;

    while (nextUrl && pagesVisited < 10) {
      const xml = await this.request(nextUrl, { method: "GET" });
      const entries = parseSharedContactEntries(xml);
      const match = entries.find((entry) => entryHasEmail(entry.xml, email));
      if (match) return match;

      nextUrl = extractLinkHref(xml, "next");
      pagesVisited += 1;
    }

    return undefined;
  }

  private async request(url: string, init: RequestInit): Promise<string> {
    return withRateLimitRetry(async () => {
      const token = await this.accessToken();
      const response = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          "GData-Version": "3.0",
          ...(init.headers ?? {})
        }
      });

      const text = await response.text();

      if (!response.ok) {
        if (response.status === 429 || response.status === 503) {
          const retryError = new Error(text || response.statusText) as Error & { status?: number };
          retryError.status = response.status;
          throw retryError;
        }
        throw new AppError(`Erro na API de contatos compartilhados do Workspace: ${text || response.statusText}`, 502);
      }

      return text;
    }).catch((error) => {
      if (error instanceof AppError) throw error;
      throw new AppError(
        `Erro na API de contatos compartilhados do Workspace: ${error instanceof Error ? error.message : "Erro inesperado"}`,
        502
      );
    });
  }

  private async accessToken(): Promise<string> {
    const token = await this.googleAuth([domainSharedContactsScope]).getAccessToken();
    if (!token.token) {
      throw new AppError("Nao foi possivel obter token da conta de servico do Workspace", 502);
    }

    return token.token;
  }

  private directory(): admin_directory_v1.Admin {
    return google.admin({ version: "directory_v1", auth: this.googleAuth(directoryGroupScopes) as never });
  }

  private googleAuth(scopes: string[]) {
    const config = this.settingsRepository.getResolvedConfig();
    if (config.decryptionFailed) {
      throw new AppError(
        "Nao foi possivel descriptografar a chave privada salva (AUTH_SESSION_SECRET alterado). Reenvie o .json em Configuracoes.",
        500
      );
    }

    if (!config.serviceAccountEmail || !config.adminEmail || !config.privateKey) {
      throw new AppError("Configuracao do Google Workspace incompleta (verifique Configuracoes ou .env)", 500);
    }

    return new google.auth.JWT({
      email: config.serviceAccountEmail,
      key: config.privateKey,
      scopes,
      subject: config.adminEmail
    });
  }

  private async ensureGroup(teamName: string): Promise<string> {
    const directory = this.directory();
    const groupEmail = this.groupEmail(teamName);

    try {
      await directory.groups.get({ groupKey: groupEmail });
      return groupEmail;
    } catch (error) {
      if (!this.isGoogleNotFound(error)) {
        throw this.wrapDirectoryError(error, `Nao foi possivel consultar o grupo ${groupEmail}`);
      }
    }

    try {
      await directory.groups.insert({
        requestBody: {
          email: groupEmail,
          name: teamName,
          description: `Grupo sincronizado pelo MAILBOX para a equipe ${teamName}`
        }
      });
    } catch (error) {
      if (!this.isGoogleConflict(error)) {
        throw this.wrapDirectoryError(error, `Nao foi possivel criar o grupo ${groupEmail}`);
      }
    }

    return groupEmail;
  }

  private async ensureGroupMember(groupEmail: string, memberEmail: string): Promise<void> {
    const directory = this.directory();

    try {
      await directory.members.get({ groupKey: groupEmail, memberKey: memberEmail });
      return;
    } catch (error) {
      if (!this.isGoogleNotFound(error)) {
        throw this.wrapDirectoryError(error, `Nao foi possivel consultar membro ${memberEmail} no grupo ${groupEmail}`);
      }
    }

    try {
      await directory.members.insert({
        groupKey: groupEmail,
        requestBody: {
          email: memberEmail,
          role: "MEMBER"
        }
      });
    } catch (error) {
      if (!this.isGoogleConflict(error)) {
        throw this.wrapDirectoryError(error, `Nao foi possivel adicionar ${memberEmail} ao grupo ${groupEmail}`);
      }
    }
  }

  private async removeGroupMember(groupEmail: string, memberEmail: string): Promise<void> {
    const directory = this.directory();

    try {
      await directory.members.delete({ groupKey: groupEmail, memberKey: memberEmail });
    } catch (error) {
      if (!this.isGoogleNotFound(error)) {
        throw this.wrapDirectoryError(error, `Nao foi possivel remover ${memberEmail} do grupo ${groupEmail}`);
      }
    }
  }

  private groupEmail(teamName: string): string {
    return `${slugify(teamName)}@${this.domain()}`;
  }

  private feedUrl(): string {
    return `https://www.google.com/m8/feeds/contacts/${encodeURIComponent(this.domain())}/full`;
  }

  private domain(): string {
    const config = this.settingsRepository.getResolvedConfig();
    if (!config.domain) {
      throw new AppError("Dominio do Google Workspace nao configurado (verifique Configuracoes ou .env)", 500);
    }

    return config.domain;
  }

  private isGoogleNotFound(error: unknown): boolean {
    return this.googleErrorCode(error) === 404;
  }

  private isGoogleConflict(error: unknown): boolean {
    return this.googleErrorCode(error) === 409;
  }

  private googleErrorCode(error: unknown): number | undefined {
    return (error as { code?: number; response?: { status?: number } }).code ?? (error as { response?: { status?: number } }).response?.status;
  }

  private wrapDirectoryError(error: unknown, fallbackMessage: string): AppError {
    const data = (error as { response?: { data?: unknown } }).response?.data;
    const message = typeof data === "string" ? data : JSON.stringify(data ?? fallbackMessage);
    return new AppError(`${fallbackMessage}: ${message}`, 502);
  }

  private async log(action: string, message: string, metadata?: Record<string, unknown>): Promise<void> {
    try {
      await this.syncLogRepository.save(
        new SyncLog({
          action,
          status: "success",
          message,
          metadata
        })
      );
    } catch {
      // O log nao deve transformar uma operacao concluida no Workspace em falha do CRUD.
    }
  }
}
