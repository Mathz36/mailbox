import { google } from "googleapis";
import { AppError } from "../../../shared/errors/AppError.js";
import type { Contact } from "../../contacts/entities/Contact.js";
import type { Team } from "../../teams/entities/Team.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import type { GoogleContactsProvider, GoogleContactSyncResult } from "./GoogleContactsProvider.js";

const domainSharedContactsScope = "https://www.google.com/m8/feeds";

type SharedContactEntry = {
  id?: string;
  editUrl?: string;
  xml: string;
};

export class GoogleWorkspaceSharedContactsProvider implements GoogleContactsProvider {
  constructor(private readonly syncLogRepository = new SyncLogRepository()) {}

  async syncContact(contact: Contact): Promise<GoogleContactSyncResult> {
    const existing = await this.findContactByEmail(contact.email);

    if (existing?.editUrl) {
      await this.request(existing.editUrl, {
        method: "PUT",
        headers: {
          "Content-Type": "application/atom+xml",
          "If-Match": "*"
        },
        body: this.buildContactXml(contact, existing.id)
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
      body: this.buildContactXml(contact)
    });
    const created = this.parseEntry(xml);

    await this.log("syncContact", `Contato compartilhado ${contact.displayName} criado no Workspace`, {
      contactId: contact.id,
      email: contact.email,
      domain: this.domain()
    });

    return { resourceName: created?.id };
  }

  async syncTeamLabel(team: Team): Promise<void> {
    await this.log("syncTeamLabel", `Equipe ${team.name} registrada para sincronização Workspace`, {
      teamId: team.id,
      domain: this.domain()
    });
  }

  async addContactToLabel(contact: Contact, labelName: string): Promise<void> {
    await this.log(
      "addContactToLabel",
      `Contato ${contact.displayName} disponível no diretório compartilhado ${this.domain()}`,
      {
        contactId: contact.id,
        marcadorLogico: labelName,
        observacao: "No Google Workspace, contatos compartilhados do domínio ficam visíveis para todos os usuários."
      }
    );
  }

  private async findContactByEmail(email: string): Promise<SharedContactEntry | undefined> {
    const xml = await this.request(`${this.feedUrl()}?q=${encodeURIComponent(email)}&max-results=25`, {
      method: "GET"
    });
    const entries = this.parseEntries(xml);

    return entries.find((entry) => this.entryHasEmail(entry.xml, email));
  }

  private async request(url: string, init: RequestInit): Promise<string> {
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
      throw new AppError(`Erro na API de contatos compartilhados do Workspace: ${text || response.statusText}`, 502);
    }

    return text;
  }

  private async accessToken(): Promise<string> {
    const serviceAccountEmail = process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL;
    const adminEmail = process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL;
    const privateKey = this.privateKey();

    if (!serviceAccountEmail || !adminEmail || !privateKey) {
      throw new AppError("Configuração do Google Workspace incompleta no .env", 500);
    }

    const auth = new google.auth.JWT({
      email: serviceAccountEmail,
      key: privateKey,
      scopes: [domainSharedContactsScope],
      subject: adminEmail
    });
    const token = await auth.getAccessToken();

    if (!token.token) {
      throw new AppError("Não foi possível obter token da conta de serviço do Workspace", 502);
    }

    return token.token;
  }

  private buildContactXml(contact: Contact, id?: string): string {
    const fullName = this.escapeXml(contact.displayName);
    const email = this.escapeXml(contact.email);
    const idXml = id ? `<atom:id>${this.escapeXml(id)}</atom:id>` : "";

    return `<?xml version="1.0" encoding="UTF-8"?>
<atom:entry xmlns:atom="http://www.w3.org/2005/Atom" xmlns:gd="http://schemas.google.com/g/2005">
  <atom:category scheme="http://schemas.google.com/g/2005#kind" term="http://schemas.google.com/contact/2008#contact" />
  ${idXml}
  <gd:name>
    <gd:givenName>${fullName}</gd:givenName>
    <gd:fullName>${fullName}</gd:fullName>
  </gd:name>
  <atom:content type="text">Sincronizado pela Carteira de Emails</atom:content>
  <gd:email rel="http://schemas.google.com/g/2005#work" primary="true" address="${email}" displayName="${fullName}" />
</atom:entry>`;
  }

  private parseEntries(xml: string): SharedContactEntry[] {
    return xml.match(/<entry[\s\S]*?<\/entry>/g)?.map((entryXml) => this.parseEntry(entryXml)).filter(Boolean) ?? [];
  }

  private parseEntry(xml: string): SharedContactEntry {
    return {
      id: this.decodeXml(this.match(xml, /<id>([\s\S]*?)<\/id>/)),
      editUrl: this.decodeXml(this.match(xml, /<link[^>]+rel=["']edit["'][^>]+href=["']([^"']+)["']/)),
      xml
    };
  }

  private entryHasEmail(xml: string, email: string): boolean {
    const addresses = [...xml.matchAll(/<gd:email[^>]+address=["']([^"']+)["']/g)].map((match) =>
      this.decodeXml(match[1]).toLowerCase()
    );

    return addresses.includes(email.toLowerCase());
  }

  private match(value: string, pattern: RegExp): string | undefined {
    return value.match(pattern)?.[1];
  }

  private feedUrl(): string {
    return `https://www.google.com/m8/feeds/contacts/${encodeURIComponent(this.domain())}/full`;
  }

  private domain(): string {
    return process.env.GOOGLE_WORKSPACE_DOMAIN ?? "dominio.com.br";
  }

  private privateKey(): string | undefined {
    const base64Key = process.env.GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64;
    if (base64Key) {
      return Buffer.from(base64Key, "base64").toString("utf8");
    }

    return process.env.GOOGLE_WORKSPACE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  }

  private escapeXml(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  private decodeXml(value?: string): string {
    return (value ?? "")
      .replace(/&quot;/g, "\"")
      .replace(/&apos;/g, "'")
      .replace(/&gt;/g, ">")
      .replace(/&lt;/g, "<")
      .replace(/&amp;/g, "&");
  }

  private async log(action: string, message: string, metadata?: Record<string, unknown>): Promise<void> {
    await this.syncLogRepository.save(
      new SyncLog({
        action,
        status: "success",
        message,
        metadata
      })
    );
  }
}
