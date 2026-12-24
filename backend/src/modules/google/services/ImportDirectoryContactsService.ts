import { AppError } from "../../../shared/errors/AppError.js";
import { Contact } from "../../contacts/entities/Contact.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { WorkspaceSettingsRepository } from "../../settings/repositories/WorkspaceSettingsRepository.js";
import { isLocalOnlyTeam, LOCAL_ONLY_TEAM_NAME } from "../../teams/constants/localOnlyTeam.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { EnsureLocalOnlyTeamService } from "../../teams/services/EnsureLocalOnlyTeamService.js";
import type { GoogleContactsProvider, GoogleDirectoryContact } from "../providers/GoogleContactsProvider.js";
import { createGoogleContactsProvider } from "../providers/createGoogleContactsProvider.js";

export type DirectoryImportMode = "merge" | "replace";

export type ImportDirectoryOptions = {
  mode?: DirectoryImportMode;
  addEmails?: string[];
  updateEmails?: string[];
  removeEmails?: string[];
};

export type DirectoryPreviewAddItem = {
  code: string;
  name: string;
  displayName: string;
  email: string;
  teamId?: string;
  teamName: string;
  resourceName?: string;
};

export type DirectoryPreviewUpdateItem = {
  id: string;
  email: string;
  before: { code: string; name: string; teamName: string };
  after: { code: string; name: string; teamId?: string; teamName: string };
  resourceName?: string;
};

export type DirectoryPreviewLocalOnlyItem = {
  id: string;
  code: string;
  name: string;
  displayName: string;
  email: string;
  teamName: string;
  lastSyncedAt?: string;
};

export type DirectoryImportPreview = {
  totalInDirectory: number;
  toAdd: DirectoryPreviewAddItem[];
  toUpdate: DirectoryPreviewUpdateItem[];
  unchanged: number;
  onlyLocal: DirectoryPreviewLocalOnlyItem[];
};

export type ImportDirectoryContactsResult = {
  mode: DirectoryImportMode;
  total: number;
  added: number;
  updated: number;
  removed: number;
  keptLocal: number;
  ignored: number;
  assignedToTeams: number;
  assignedToNoTeam: number;
};

type AnalyzedDirectory = {
  localContacts: Contact[];
  storedTeams: Awaited<ReturnType<TeamRepository["findAll"]>>;
  externalContacts: GoogleDirectoryContact[];
  ignored: number;
  teamByMemberEmail: Map<string, string>;
  preview: DirectoryImportPreview;
};

export class ImportDirectoryContactsService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly provider: GoogleContactsProvider = createGoogleContactsProvider(),
    private readonly syncLogRepository = new SyncLogRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly settingsRepository = new WorkspaceSettingsRepository()
  ) {}

  async preview(): Promise<DirectoryImportPreview> {
    const analysis = await this.analyze();
    return analysis.preview;
  }

  async execute(options: ImportDirectoryOptions = {}): Promise<ImportDirectoryContactsResult> {
    const mode: DirectoryImportMode = options.mode ?? "replace";

    try {
      const analysis = await this.analyze();
      const { localContacts, storedTeams, externalContacts, ignored, teamByMemberEmail, preview } = analysis;
      const noTeam = await new EnsureLocalOnlyTeamService(this.teamRepository).execute(storedTeams);

      const normalizeSet = (list?: string[]) =>
        list !== undefined ? new Set(list.map((email) => email.trim().toLowerCase())) : undefined;

      const addFilter = normalizeSet(options.addEmails);
      const updateFilter = normalizeSet(options.updateEmails);
      const removeFilter = normalizeSet(options.removeEmails);

      const localByEmail = new Map(localContacts.map((contact) => [contact.email, contact]));
      const externalByEmail = new Map(externalContacts.map((contact) => [contact.email, contact]));
      const updatePreviewByEmail = new Map(preview.toUpdate.map((item) => [item.email, item]));

      const usedCodes = new Set<string>();
      const finalContacts: Contact[] = [];

      let added = 0;
      let updated = 0;
      let removed = 0;
      let keptLocal = 0;
      let assignedToTeams = 0;
      let assignedToNoTeam = 0;

      // 1. Decide which local-only contacts (not in Workspace) are kept vs removed
      for (const local of localContacts) {
        if (externalByEmail.has(local.email)) continue;

        const shouldRemove =
          removeFilter !== undefined ? removeFilter.has(local.email) : mode === "replace";

        if (shouldRemove) {
          removed += 1;
        } else {
          keptLocal += 1;
          usedCodes.add(local.code.toLowerCase());
          finalContacts.push(local);
        }
      }

      // 2. Process contacts present in Workspace
      for (const directoryContact of externalContacts) {
        const existing = localByEmail.get(directoryContact.email);
        const workspaceTeamId = teamByMemberEmail.get(directoryContact.email);
        const teamId = workspaceTeamId ?? noTeam.id;

        if (!existing) {
          const shouldAdd = addFilter !== undefined ? addFilter.has(directoryContact.email) : true;
          if (!shouldAdd) continue;

          const parsed = this.parseDisplayName(directoryContact);
          const code = this.uniqueCode(parsed.code, usedCodes);
          if (workspaceTeamId) assignedToTeams += 1;
          else assignedToNoTeam += 1;

          added += 1;
          finalContacts.push(
            new Contact({
              code,
              name: parsed.name,
              email: directoryContact.email,
              teamId,
              googleResourceName: directoryContact.resourceName,
              lastSyncedAt: new Date().toISOString()
            })
          );
          continue;
        }

        const hasChanges = updatePreviewByEmail.has(directoryContact.email);
        const shouldUpdate =
          hasChanges && (updateFilter !== undefined ? updateFilter.has(directoryContact.email) : true);

        if (shouldUpdate) {
          const parsed = this.parseDisplayName(directoryContact, existing);
          const code = this.uniqueCode(parsed.code, usedCodes);
          existing.update({
            code,
            name: parsed.name,
            teamId,
            googleResourceName: directoryContact.resourceName ?? existing.googleResourceName,
            lastSyncedAt: new Date().toISOString()
          });
          updated += 1;
        } else {
          usedCodes.add(existing.code.toLowerCase());
          if (!hasChanges) {
            existing.update({
              googleResourceName: directoryContact.resourceName ?? existing.googleResourceName,
              lastSyncedAt: new Date().toISOString()
            });
          }
        }

        if (existing.teamId && existing.teamId !== noTeam.id) assignedToTeams += 1;
        else assignedToNoTeam += 1;

        finalContacts.push(existing);
      }

      await this.contactRepository.replaceAll(finalContacts);

      const result: ImportDirectoryContactsResult = {
        mode,
        total: finalContacts.length,
        added,
        updated,
        removed,
        keptLocal,
        ignored,
        assignedToTeams,
        assignedToNoTeam
      };

      await this.syncLogRepository.save(
        new SyncLog({
          action: "importDirectoryContacts",
          status: "success",
          message: `Diretorio importado (${mode === "merge" ? "mesclar" : "espelhar"}): ${added} novo(s), ${updated} atualizado(s), ${removed} removido(s), ${keptLocal} mantido(s) localmente`,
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

  private async analyze(): Promise<AnalyzedDirectory> {
    const domain = this.settingsRepository.getResolvedConfig().domain?.trim().toLowerCase();
    if (!domain) {
      throw new AppError("Variavel de ambiente GOOGLE_WORKSPACE_DOMAIN nao configurada", 500);
    }

    const [localContacts, directoryContacts, storedTeams] = await Promise.all([
      this.contactRepository.findAll(),
      this.provider.listDirectoryContacts(),
      this.teamRepository.findAll()
    ]);

    const workspaceTeams = storedTeams.filter((team) => !isLocalOnlyTeam(team.name));
    const teamNameById = new Map(storedTeams.map((team) => [team.id, team.name]));
    const ignored = directoryContacts.filter((contact) => this.isDomainEmail(contact.email, domain)).length;
    const externalContacts = this.uniqueByEmail(
      directoryContacts.filter((contact) => !this.isDomainEmail(contact.email, domain))
    );
    const localByEmail = new Map(localContacts.map((contact) => [contact.email, contact]));
    const externalEmailSet = new Set(externalContacts.map((contact) => contact.email));
    const teamByMemberEmail = await this.loadTeamMemberships(workspaceTeams);

    const previewUsedCodes = new Set<string>(
      localContacts.filter((c) => !externalEmailSet.has(c.email)).map((c) => c.code.toLowerCase())
    );

    const toAdd: DirectoryPreviewAddItem[] = [];
    const toUpdate: DirectoryPreviewUpdateItem[] = [];
    let unchanged = 0;

    for (const directoryContact of externalContacts) {
      const existing = localByEmail.get(directoryContact.email);
      const workspaceTeamId = teamByMemberEmail.get(directoryContact.email);
      const nextTeamName = workspaceTeamId
        ? (teamNameById.get(workspaceTeamId) ?? LOCAL_ONLY_TEAM_NAME)
        : LOCAL_ONLY_TEAM_NAME;

      if (!existing) {
        const parsed = this.parseDisplayName(directoryContact);
        const code = this.uniqueCode(parsed.code, previewUsedCodes);
        toAdd.push({
          code,
          name: parsed.name,
          displayName: Contact.makeDisplayName(code, parsed.name),
          email: directoryContact.email,
          teamId: workspaceTeamId,
          teamName: nextTeamName,
          resourceName: directoryContact.resourceName
        });
        continue;
      }

      const parsed = this.parseDisplayName(directoryContact, existing);
      const code = this.uniqueCode(parsed.code, previewUsedCodes);
      const currentTeamName = existing.teamId
        ? (teamNameById.get(existing.teamId) ?? LOCAL_ONLY_TEAM_NAME)
        : LOCAL_ONLY_TEAM_NAME;

      const changed =
        existing.code !== code ||
        existing.name !== parsed.name ||
        currentTeamName.toLowerCase() !== nextTeamName.toLowerCase();

      if (changed) {
        toUpdate.push({
          id: existing.id,
          email: existing.email,
          before: { code: existing.code, name: existing.name, teamName: currentTeamName },
          after: { code, name: parsed.name, teamId: workspaceTeamId, teamName: nextTeamName },
          resourceName: directoryContact.resourceName
        });
      } else {
        unchanged += 1;
      }
    }

    const onlyLocal: DirectoryPreviewLocalOnlyItem[] = localContacts
      .filter((contact) => !externalEmailSet.has(contact.email))
      .map((contact) => ({
        id: contact.id,
        code: contact.code,
        name: contact.name,
        displayName: contact.displayName,
        email: contact.email,
        teamName: contact.teamId ? (teamNameById.get(contact.teamId) ?? LOCAL_ONLY_TEAM_NAME) : LOCAL_ONLY_TEAM_NAME,
        lastSyncedAt: contact.lastSyncedAt
      }));

    return {
      localContacts,
      storedTeams,
      externalContacts,
      ignored,
      teamByMemberEmail,
      preview: {
        totalInDirectory: externalContacts.length,
        toAdd,
        toUpdate,
        unchanged,
        onlyLocal
      }
    };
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
    return [
      ...new Map(
        contacts.map((contact) => [
          contact.email.trim().toLowerCase(),
          {
            ...contact,
            email: contact.email.trim().toLowerCase()
          }
        ])
      ).values()
    ];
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
