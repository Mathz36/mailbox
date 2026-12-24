import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeSqliteDatabase } from "../src/database/SqliteDatabase.js";
import { Contact } from "../src/modules/contacts/entities/Contact.js";
import { ContactRepository } from "../src/modules/contacts/repositories/ContactRepository.js";
import { ExportContactsCsvService } from "../src/modules/contacts/services/ExportContactsCsvService.js";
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
import { Team } from "../src/modules/teams/entities/Team.js";
import { TeamRepository } from "../src/modules/teams/repositories/TeamRepository.js";

describe("CSV Diff/Import/Export, Directory Import, and Sync services", () => {
  let tempDir: string;
  let dbPath: string;
  let contactRepo: ContactRepository;
  let teamRepo: TeamRepository;
  let importLogRepo: ImportLogRepository;
  let syncLogRepo: SyncLogRepository;
  const originalDomain = process.env.GOOGLE_WORKSPACE_DOMAIN;

  beforeEach(async () => {
    process.env.WORKSPACE_SYNC_DELAY_MS = "0";
    tempDir = await mkdtemp(join(tmpdir(), "mailbox-import-sync-test-"));
    dbPath = join(tempDir, "mailbox.db");
    contactRepo = new ContactRepository(dbPath);
    teamRepo = new TeamRepository(dbPath);
    importLogRepo = new ImportLogRepository(dbPath);
    syncLogRepo = new SyncLogRepository(dbPath);
  });

  afterEach(async () => {
    if (originalDomain === undefined) delete process.env.GOOGLE_WORKSPACE_DOMAIN;
    else process.env.GOOGLE_WORKSPACE_DOMAIN = originalDomain;
    closeSqliteDatabase(dbPath);
    await rm(tempDir, { recursive: true, force: true });
  });

  it("rejects empty or invalid header CSV without wiping existing contacts", async () => {
    await contactRepo.save(new Contact({ code: "001", name: "Existing", email: "existing@externo.com" }));
    const service = new ImportContactsCsvService(contactRepo, teamRepo, importLogRepo);

    const previewEmpty = await service.preview("codigo,nome,email,equipe\n", "replace");
    assert.equal(previewEmpty.valid, false);
    assert.equal((await contactRepo.findAll()).length, 1);

    const logBadHeader = await service.execute("code,name,email,team\n1,A,a@b.com,X\n", "replace");
    assert.equal(logBadHeader.imported, 0);
    assert.match(logBadHeader.errors[0].reason, /Cabecalho invalido/);
    assert.equal((await contactRepo.findAll()).length, 1);
  });

  it("computes accurate Diff preview and supports merge vs replace modes and 4-column export", async () => {
    const comercial = await teamRepo.save(new Team({ name: "Comercial" }));
    const existingKept = await contactRepo.save(
      new Contact({ code: "100", name: "Mantido", email: "mantido@externo.com", teamId: comercial.id })
    );
    const existingUpdated = await contactRepo.save(
      new Contact({
        code: "101",
        name: "Joao Antigo",
        email: "joao@externo.com",
        teamId: comercial.id,
        googleResourceName: "google/joao"
      })
    );

    const service = new ImportContactsCsvService(contactRepo, teamRepo, importLogRepo);
    const csv = [
      "Código;Nome;Email;Equipe",
      "101;Joao Novo;joao@externo.com;Comercial",
      "102;Maria;maria@externo.com;Financeiro"
    ].join("\n");

    const mergePreview = await service.preview(csv, "merge");
    assert.equal(mergePreview.valid, true);
    assert.equal(mergePreview.toAdd.length, 1);
    assert.equal(mergePreview.toUpdate.length, 1);
    assert.equal(mergePreview.toRemove.length, 0);
    assert.deepEqual(mergePreview.newTeams, ["Financeiro"]);

    const replacePreview = await service.preview(csv, "replace");
    assert.equal(replacePreview.toRemove.length, 1);
    assert.equal(replacePreview.toRemove[0].email, "mantido@externo.com");

    // Execute merge: mantido@externo.com stays!
    const mergeLog = await service.execute(csv, "merge");
    assert.equal(mergeLog.mode, "merge");
    assert.equal(mergeLog.added, 1);
    assert.equal(mergeLog.updated, 1);
    assert.equal(mergeLog.removed, 0);
    assert.equal((await contactRepo.findAll()).length, 3);
    assert.ok(await contactRepo.findById(existingKept.id));

    const joao = await contactRepo.findByEmail("joao@externo.com");
    assert.equal(joao?.id, existingUpdated.id);
    assert.equal(joao?.googleResourceName, "google/joao");

    // Export CSV has 4 columns without status
    const exported = await new ExportContactsCsvService(contactRepo, teamRepo).execute();
    assert.equal(exported.split("\n")[0], "codigo,nome,email,equipe");

    // Execute replace: mantido@externo.com is removed!
    const replaceLog = await service.execute(csv, "replace");
    assert.equal(replaceLog.mode, "replace");
    assert.equal(replaceLog.removed, 1);
    assert.equal((await contactRepo.findAll()).length, 2);
  });

  it("requires GOOGLE_WORKSPACE_DOMAIN for directory import and parses displayName safely", async () => {
    delete process.env.GOOGLE_WORKSPACE_DOMAIN;

    const directoryContacts: GoogleDirectoryContact[] = [
      { resourceName: "r1", displayName: "101 - Joao Silva", email: "joao@externo.com" },
      { resourceName: "r2", displayName: "Maria Souza - Parceira", email: "maria@externo.com" },
      { resourceName: "r3", displayName: "Interno", email: "interno@dominio.com.br" }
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

    process.env.GOOGLE_WORKSPACE_DOMAIN = "dominio.com.br";
    const comercial = await teamRepo.save(new Team({ name: "Comercial" }));

    const result = await service.execute();
    assert.equal(result.total, 2);
    assert.equal(result.ignored, 1);
    assert.equal(result.assignedToTeams, 1);
    assert.equal(result.assignedToNoTeam, 1);

    const joao = await contactRepo.findByEmail("joao@externo.com");
    assert.equal(joao?.code, "101");
    assert.equal(joao?.teamId, comercial.id);
  });

  it("previews directory diff and applies selective merge/replace choices safely", async () => {
    process.env.GOOGLE_WORKSPACE_DOMAIN = "dominio.com.br";
    const comercial = await teamRepo.save(new Team({ name: "Comercial" }));
    await contactRepo.save(
      new Contact({ code: "101", name: "Joao Antigo", email: "joao@externo.com", teamId: comercial.id })
    );
    await contactRepo.save(
      new Contact({ code: "999", name: "Local Ainda Nao Sincronizado", email: "local@externo.com", teamId: comercial.id })
    );

    const directoryContacts: GoogleDirectoryContact[] = [
      { resourceName: "r1", displayName: "101 - Joao Atualizado", email: "joao@externo.com" },
      { resourceName: "r2", displayName: "202 - Novo Externo", email: "novo@externo.com" },
      { resourceName: "r3", displayName: "203 - Ignorar Esse", email: "skip@externo.com" }
    ];

    const provider: GoogleContactsProvider = {
      listDirectoryContacts: async () => directoryContacts,
      listTeamMemberEmails: async (team) => (team.name === "Comercial" ? ["joao@externo.com", "novo@externo.com"] : []),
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
    const preview = await service.preview();
    assert.equal(preview.toAdd.length, 2);
    assert.equal(preview.toUpdate.length, 1);
    assert.equal(preview.onlyLocal.length, 1);
    assert.equal(preview.onlyLocal[0].email, "local@externo.com");

    // Apply selective merge: add only novo@externo.com, update joao, keep local@externo.com!
    const result = await service.execute({
      mode: "merge",
      addEmails: ["novo@externo.com"],
      updateEmails: ["joao@externo.com"],
      removeEmails: []
    });

    assert.equal(result.added, 1);
    assert.equal(result.updated, 1);
    assert.equal(result.removed, 0);
    assert.equal(result.keptLocal, 1);

    assert.ok(await contactRepo.findByEmail("local@externo.com"));
    assert.ok(await contactRepo.findByEmail("novo@externo.com"));
    assert.equal(await contactRepo.findByEmail("skip@externo.com"), undefined);
    assert.equal((await contactRepo.findByEmail("joao@externo.com"))?.name, "Joao Atualizado");
  });

  it("records error SyncLogs and continues batch sync on partial failures", async () => {
    const teamOk = await teamRepo.save(new Team({ name: "Comercial" }));
    const teamFail = await teamRepo.save(new Team({ name: "Juridico" }));

    await contactRepo.save(new Contact({ code: "1", name: "Ok", email: "ok@externo.com", teamId: teamOk.id }));
    const contactFail = await contactRepo.save(
      new Contact({ code: "2", name: "Fail", email: "fail@externo.com", teamId: teamOk.id })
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

    const errorLogs = await new ListSyncLogsService(syncLogRepo).execute({ status: "error" });
    assert.equal(errorLogs.pagination.total, 2);

    await syncLogRepo.save(new SyncLog({ action: "syncTeamLabel", status: "success", message: "Legacy" }));
    const groupLogs = await new ListSyncLogsService(syncLogRepo).execute({ action: "syncTeamGroup" });
    assert.equal(groupLogs.pagination.total, 2);
  });
});
