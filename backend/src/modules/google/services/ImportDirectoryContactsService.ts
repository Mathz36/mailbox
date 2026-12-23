import { AppError } from "../../../shared/errors/AppError.js";
import { Contact } from "../../contacts/entities/Contact.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { EnsureLocalOnlyTeamService } from "../../teams/services/EnsureLocalOnlyTeamService.js";
import type { GoogleContactsProvider, GoogleDirectoryContact } from "../providers/GoogleContactsProvider.js";
import { createGoogleContactsProvider } from "../providers/createGoogleContactsProvider.js";

export type ImportDirectoryContactsResult = {
  total: number;
  added: number;
  updated: number;
  removed: number;
  ignored: number;
  assignedToTeams: number;
  assignedToNoTeam: number;
};

export class ImportDirectoryContactsService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly provider: GoogleContactsProvider = createGoogleContactsProvider(),
    private readonly syncLogRepository = new SyncLogRepository(),
    private readonly teamRepository = new TeamRepository()
  ) {}

  async execute(): Promise<ImportDirectoryContactsResult> {
    const domain = process.env.GOOGLE_WORKSPACE_DOMAIN?.trim().toLowerCase();
    if (!domain) {
      throw new AppError("Variavel de ambiente GOOGLE_WORKSPACE_DOMAIN nao configurada", 500);
    }

    try {
      const [localContacts, directoryContacts, storedTeams] = await Promise.all([
        this.contactRepository.findAll(),
        this.provider.listDirectoryContacts(),
        this.teamRepository.findAll()
      ]);
      const noTeam = await new EnsureLocalOnlyTeamService(this.teamRepository).execute(storedTeams);
      const workspaceTeams = storedTeams.filter((team) => !isLocalOnlyTeam(team.name));
      const ignored = directoryContacts.filter((contact) => this.isDomainEmail(contact.email, domain)).length;
      const externalContacts = this.uniqueByEmail(
        directoryContacts.filter((contact) => !this.isDomainEmail(contact.email, domain))
      );
      const localByEmail = new Map(localContacts.map((contact) => [contact.email, contact]));
      const teamByMemberEmail = await this.loadTeamMemberships(workspaceTeams);
      const usedCodes = new Set<string>();
      let added = 0;
      let updated = 0;
      let assignedToTeams = 0;
      let assignedToNoTeam = 0;

      const contacts = externalContacts.map((directoryContact) => {
        const existing = localByEmail.get(directoryContact.email);
        const parsed = this.parseDisplayName(directoryContact, existing);
        const code = this.uniqueCode(parsed.code, usedCodes);
        const workspaceTeamId = teamByMemberEmail.get(directoryContact.email);
        const teamId = workspaceTeamId ?? noTeam.id;
        if (workspaceTeamId) assignedToTeams += 1;
        else assignedToNoTeam += 1;

        if (!existing) {
          added += 1;
          return new Contact({
            code,
            name: parsed.name,
            email: directoryContact.email,
            teamId,
            googleResourceName: directoryContact.resourceName,
            lastSyncedAt: new Date().toISOString()
          });
        }

        existing.update({
          code,
          name: parsed.name,
          teamId,
          googleResourceName: directoryContact.resourceName ?? existing.googleResourceName,
          lastSyncedAt: new Date().toISOString()
        });
        updated += 1;
        return existing;
      });

      const externalEmailSet = new Set(externalContacts.map((item) => item.email));
      const removed = localContacts.filter((contact) => !externalEmailSet.has(contact.email)).length;
      await this.contactRepository.replaceAll(contacts);

      const result = { total: contacts.length, added, updated, removed, ignored, assignedToTeams, assignedToNoTeam };
      await this.syncLogRepository.save(
        new SyncLog({
          action: "importDirectoryContacts",
          status: "success",
          message: `Diretorio importado: ${added} novo(s), ${updated} atualizado(s), ${removed} removido(s), ${assignedToTeams} vinculado(s) a equipes e ${assignedToNoTeam} sem equipe`,
          metadata: result
        })
      );

      return result;
    } catch (error) {
      await this.syncLogRepository
        .save(
          new SyncLog({
            action: "importDirectoryContacts",
            status: "error",
            message: error instanceof Error ? error.message : "Erro ao importar diretorio do Workspace"
          })
        )
        .catch(() => undefined);
      throw error;
    }
  }

  private async loadTeamMemberships(teams: Awaited<ReturnType<TeamRepository["findAll"]>>): Promise<Map<string, string>> {
    const memberships = await Promise.all(
      teams.map(async (team) => ({ team, emails: await this.provider.listTeamMemberEmails(team) }))
    );
    const teamByMemberEmail = new Map<string, string>();

    for (const { team, emails } of memberships) {
      for (const email of emails) {
        const normalizedEmail = email.trim().toLowerCase();
        if (!teamByMemberEmail.has(normalizedEmail)) teamByMemberEmail.set(normalizedEmail, team.id);
      }
    }

    return teamByMemberEmail;
  }

  private uniqueByEmail(contacts: GoogleDirectoryContact[]): GoogleDirectoryContact[] {
    return [...new Map(contacts.map((contact) => [contact.email.trim().toLowerCase(), {
      ...contact,
      email: contact.email.trim().toLowerCase()
    }])).values()];
  }

  private isDomainEmail(email: string, domain: string): boolean {
    return email.toLowerCase().endsWith(`@${domain}`);
  }

  private parseDisplayName(directoryContact: GoogleDirectoryContact, existing?: Contact): { code: string; name: string } {
    const displayName = directoryContact.displayName.trim();
    const separator = displayName.match(/^(\S+)\s+-\s+(.+)$/);

    if (separator) return { code: separator[1].trim(), name: separator[2].trim() };
    if (existing) return { code: existing.code, name: displayName || existing.name };

    return {
      code: directoryContact.email.split("@")[0],
      name: displayName || directoryContact.email.split("@")[0]
    };
  }

  private uniqueCode(preferredCode: string, usedCodes: Set<string>): string {
    const base = preferredCode.trim() || "contato";
    let code = base;
    let suffix = 2;

    while (usedCodes.has(code.toLowerCase())) {
      code = `${base}-${suffix}`;
      suffix += 1;
    }

    usedCodes.add(code.toLowerCase());
    return code;
  }
}
