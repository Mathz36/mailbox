import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Contact } from "../src/modules/contacts/entities/Contact.js";
import { ContactRepository } from "../src/modules/contacts/repositories/ContactRepository.js";
import { ImportContactsCsvService } from "../src/modules/contacts/services/ImportContactsCsvService.js";
import type { GoogleContactsProvider, GoogleDirectoryContact } from "../src/modules/google/providers/GoogleContactsProvider.js";
import { ImportDirectoryContactsService } from "../src/modules/google/services/ImportDirectoryContactsService.js";
import { SyncAllContactsService } from "../src/modules/google/services/SyncAllContactsService.js";
import { SyncContactService } from "../src/modules/google/services/SyncContactService.js";
import { SyncTeamGroupsService } from "../src/modules/google/services/SyncTeamGroupsService.js";
import { ImportLogRepository } from "../src/modules/imports/repositories/ImportLogRepository.js";
import { SyncLog } from "../src/modules/sync/entities/SyncLog.js";
import { SyncLogRepository } from "../src/modules/sync/repositories/SyncLogRepository.js";
import { ListSyncLogsService } from "../src/modules/sync/services/ListSyncLogsService.js";
import { LOCAL_ONLY_TEAM_NAME } from "../src/modules/teams/constants/localOnlyTeam.js";
import { Team } from "../src/modules/teams/entities/Team.js";
import { TeamRepository } from "../src/modules/teams/repositories/TeamRepository.js";

describe("CSV Import, Directory Import, and Sync services", () => {
  let tempDir: string;
  let contactRepo: ContactRepository;
  let teamRepo: TeamRepository;
  let importLogRepo: ImportLogRepository;
  let syncLogRepo: SyncLogRepository;
  const originalDomain = process.env.GOOGLE_WORKSPACE_DOMAIN;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "mailbox-import-sync-test-"));
    contactRepo = new ContactRepository(join(tempDir, "contacts.json"));
    teamRepo = new TeamRepository(join(tempDir, "teams.json"));
    importLogRepo = new ImportLogRepository(join(tempDir, "import-logs.json"));
    syncLogRepo = new SyncLogRepository(join(tempDir, "sync-logs.json"));
  });

  afterEach(async () => {
    if (originalDomain === undefined) delete process.env.GOOGLE_WORKSPACE_DOMAIN;
    else process.env.GOOGLE_WORKSPACE_DOMAIN = originalDomain;
    await rm(tempDir, { recursive: true, force: true });
  });

  it("rejects empty or header-only CSV without wiping existing contacts", async () => {
    await contactRepo.save(new Contact({ code: "001", name: "Existing", email: "existing@externo.com" }));
    const service = new ImportContactsCsvService(contactRepo, teamRepo, importLogRepo);

    const logEmpty = await service.execute("codigo,nome,email,equipe\n");
    assert.equal(logEmpty.imported, 0);
    assert.equal(logEmpty.errors.length, 1);
    assert.equal((await contactRepo.findAll()).length, 1);

    const logBadHeader = await service.execute("code,name,email,team\n1,A,a@b.com,X\n");
    assert.equal(logBadHeader.imported, 0);
    assert.match(logBadHeader.errors[0].reason, /Cabecalho invalido/);
    assert.equal((await contactRepo.findAll()).length, 1);
  });

  it("imports semicolon CSV, creates SEM-EQUIPE as inactive, and preserves existing contact metadata", async () => {
    const existing = await contactRepo.save(
      new Contact({
        code: "101",
        name: "Joao Antigo",
        email: "joao@externo.com",
        googleResourceName: "google/joao"
      })
    );

    const service = new ImportContactsCsvService(contactRepo, teamRepo, importLogRepo);
    const csv = [
      "Código;Nome;Email;Equipe",
      "101;Joao Novo;joao@externo.com;Comercial",
      "102;Maria;maria@externo.com;SEM-EQUIPE"
    ].join("\n");

    const log = await service.execute(csv);
    assert.equal(log.errors.length, 0);
    assert.equal(log.imported, 2);

    const contacts = await contactRepo.findAll();
    const joao = contacts.find((c) => c.email === "joao@externo.com")!;
    assert.equal(joao.id, existing.id);
    assert.equal(joao.googleResourceName, "google/joao");
    assert.equal(joao.name, "Joao Novo");

    const noTeam = await teamRepo.findByName(LOCAL_ONLY_TEAM_NAME);
    assert.equal(noTeam?.active, false);
  });

  it("requires GOOGLE_WORKSPACE_DOMAIN for directory import and parses displayName safely", async () => {
    delete process.env.GOOGLE_WORKSPACE_DOMAIN;

    const directoryContacts: GoogleDirectoryContact[] = [
      { resourceName: "r1", displayName: "101 - Joao Silva", email: "joao@externo.com" },
      { resourceName: "r2", displayName: "Maria Souza - Parceira", email: "maria@externo.com" },
      { resourceName: "r3", displayName: "Interno", email: "interno@empresa.com.br" }
    ];

    const provider: GoogleContactsProvider = {
      listDirectoryContacts: async () => directoryContacts,
      listTeamMemberEmails: async (team) => (team.name === "Comercial" ? ["joao@externo.com"] : []),
      contactExists: async () => false,
      contactBelongsToGroup: async () => false,
      syncContact: async () => ({}),
      updateContact: async () => ({}),
      deleteContact: async () => undefined,
      deleteContactStrict: async () => undefined,
      teamGroupExists: async () => false,
      syncTeamGroup: async () => undefined,
      deleteTeamGroup: async () => undefined,
      addContactToGroup: async () => undefined,
      removeContactFromGroup: async () => undefined
    };

    const service = new ImportDirectoryContactsService(contactRepo, provider, syncLogRepo, teamRepo);
    await assert.rejects(() => service.execute(), /GOOGLE_WORKSPACE_DOMAIN/);

    process.env.GOOGLE_WORKSPACE_DOMAIN = "empresa.com.br";
    const comercial = await teamRepo.save(new Team({ name: "Comercial" }));

    const result = await service.execute();
    assert.equal(result.total, 2);
    assert.equal(result.ignored, 1);
    assert.equal(result.assignedToTeams, 1);
    assert.equal(result.assignedToNoTeam, 1);

    const joao = await contactRepo.findByEmail("joao@externo.com");
    assert.equal(joao?.code, "101");
    assert.equal(joao?.name, "Joao Silva");
    assert.equal(joao?.teamId, comercial.id);

    const maria = await contactRepo.findByEmail("maria@externo.com");
    assert.equal(maria?.code, "maria");
    assert.equal(maria?.name, "Maria Souza - Parceira");
  });

  it("records error SyncLogs and continues batch sync on partial failures", async () => {
    const teamOk = await teamRepo.save(new Team({ name: "Comercial", active: true }));
    const teamFail = await teamRepo.save(new Team({ name: "Juridico", active: true }));
    await teamRepo.save(new Team({ name: "Inativa", active: false }));

    const contactOk = await contactRepo.save(
      new Contact({ code: "1", name: "Ok", email: "ok@externo.com", teamId: teamOk.id, active: true })
    );
    const contactFail = await contactRepo.save(
      new Contact({ code: "2", name: "Fail", email: "fail@externo.com", teamId: teamOk.id, active: true })
    );

    const provider: GoogleContactsProvider = {
      listDirectoryContacts: async () => [],
      listTeamMemberEmails: async () => [],
      contactExists: async () => false,
      contactBelongsToGroup: async () => false,
      syncContact: async (contact) => {
        if (contact.id === contactFail.id) throw new Error("Workspace timeout");
        return { resourceName: `google/${contact.email}` };
      },
      updateContact: async () => ({}),
      deleteContact: async () => undefined,
      deleteContactStrict: async () => undefined,
      teamGroupExists: async () => false,
      syncTeamGroup: async (team) => {
        if (team.id === teamFail.id) throw new Error("Group quota exceeded");
      },
      deleteTeamGroup: async () => undefined,
      addContactToGroup: async () => undefined,
      removeContactFromGroup: async () => undefined
    };

    const teamsResult = await new SyncTeamGroupsService(teamRepo, provider, syncLogRepo).execute();
    assert.equal(teamsResult.total, 2);
    assert.equal(teamsResult.synced, 1);
    assert.equal(teamsResult.failed, 1);

    const syncContactService = new SyncContactService(contactRepo, teamRepo, provider, syncLogRepo);
    const contactsResult = await new SyncAllContactsService(contactRepo, syncContactService).execute();
    assert.equal(contactsResult.total, 2);
    assert.equal(contactsResult.synced, 1);
    assert.equal(contactsResult.failed, 1);
    assert.equal(contactOk.id !== contactFail.id, true);

    const errorLogs = await new ListSyncLogsService(syncLogRepo).execute({ status: "error" });
    assert.equal(errorLogs.pagination.total, 2);

    // Also verify legacy action alias filtering works
    await syncLogRepo.save(new SyncLog({ action: "syncTeamLabel", status: "success", message: "Legacy" }));
    const groupLogs = await new ListSyncLogsService(syncLogRepo).execute({ action: "syncTeamGroup" });
    assert.equal(groupLogs.pagination.total, 2);
  });
});
