import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeSqliteDatabase } from "../src/database/SqliteDatabase.js";
import { Contact } from "../src/modules/contacts/entities/Contact.js";
import { ContactRepository } from "../src/modules/contacts/repositories/ContactRepository.js";
import { CreateContactService } from "../src/modules/contacts/services/CreateContactService.js";
import { DeleteContactService } from "../src/modules/contacts/services/DeleteContactService.js";
import { UpdateContactService } from "../src/modules/contacts/services/UpdateContactService.js";
import type { GoogleContactsProvider, GoogleDirectoryContact } from "../src/modules/google/providers/GoogleContactsProvider.js";
import { SyncLogRepository } from "../src/modules/sync/repositories/SyncLogRepository.js";
import { LOCAL_ONLY_TEAM_NAME } from "../src/modules/teams/constants/localOnlyTeam.js";
import { Team } from "../src/modules/teams/entities/Team.js";
import { TeamRepository } from "../src/modules/teams/repositories/TeamRepository.js";
import { CreateTeamService } from "../src/modules/teams/services/CreateTeamService.js";
import { DeleteTeamService } from "../src/modules/teams/services/DeleteTeamService.js";
import { TransferTeamContactsService } from "../src/modules/teams/services/TransferTeamContactsService.js";
import { AppError } from "../src/shared/errors/AppError.js";

class FakeWorkspaceProvider implements GoogleContactsProvider {
  directory = new Map<string, GoogleDirectoryContact>();
  groups = new Map<string, Set<string>>();
  failOn: Partial<Record<keyof GoogleContactsProvider, Error>> = {};

  private maybeThrow(method: keyof GoogleContactsProvider) {
    const err = this.failOn[method];
    if (err) throw err;
  }

  async listDirectoryContacts(): Promise<GoogleDirectoryContact[]> {
    this.maybeThrow("listDirectoryContacts");
    return [...this.directory.values()];
  }

  async listTeamMemberEmails(team: Team): Promise<string[]> {
    this.maybeThrow("listTeamMemberEmails");
    return [...(this.groups.get(team.name) ?? [])];
  }

  async contactExists(email: string): Promise<boolean> {
    this.maybeThrow("contactExists");
    return this.directory.has(email.toLowerCase());
  }

  async contactBelongsToGroup(contact: Contact, teamName: string): Promise<boolean> {
    this.maybeThrow("contactBelongsToGroup");
    return this.groups.get(teamName)?.has(contact.email) ?? false;
  }

  async syncContact(contact: Contact) {
    this.maybeThrow("syncContact");
    const resourceName = `google/${contact.email}`;
    this.directory.set(contact.email, { resourceName, displayName: contact.displayName, email: contact.email });
    return { resourceName };
  }

  async updateContact(previousContact: Contact, nextContact: Contact) {
    this.maybeThrow("updateContact");
    if (!this.directory.has(previousContact.email)) {
      throw new AppError("Contato nao encontrado no diretorio do Google Workspace", 409);
    }
    this.directory.delete(previousContact.email);
    const resourceName = previousContact.googleResourceName ?? `google/${nextContact.email}`;
    this.directory.set(nextContact.email, { resourceName, displayName: nextContact.displayName, email: nextContact.email });
    return { resourceName };
  }

  async deleteContact(contact: Contact): Promise<void> {
    this.maybeThrow("deleteContact");
    this.directory.delete(contact.email);
  }

  async deleteContactStrict(contact: Contact): Promise<void> {
    this.maybeThrow("deleteContactStrict");
    if (!this.directory.has(contact.email)) {
      throw new AppError("Contato nao encontrado no diretorio do Google Workspace", 409);
    }
    this.directory.delete(contact.email);
  }

  async teamGroupExists(team: Team): Promise<boolean> {
    this.maybeThrow("teamGroupExists");
    return this.groups.has(team.name);
  }

  async syncTeamGroup(team: Team): Promise<void> {
    this.maybeThrow("syncTeamGroup");
    if (!this.groups.has(team.name)) this.groups.set(team.name, new Set());
  }

  async deleteTeamGroup(team: Team): Promise<void> {
    this.maybeThrow("deleteTeamGroup");
    if (!this.groups.has(team.name)) throw new AppError("Grupo nao encontrado", 409);
    this.groups.delete(team.name);
  }

  async addContactToGroup(contact: Contact, teamName: string): Promise<void> {
    this.maybeThrow("addContactToGroup");
    if (!this.groups.has(teamName)) this.groups.set(teamName, new Set());
    this.groups.get(teamName)!.add(contact.email);
  }

  async removeContactFromGroup(contact: Contact, teamName: string): Promise<void> {
    this.maybeThrow("removeContactFromGroup");
    this.groups.get(teamName)?.delete(contact.email);
  }
}

describe("Contacts, Teams, Reconciliation, and Transfer rules", () => {
  let tempDir: string;
  let dbPath: string;
  let contactRepo: ContactRepository;
  let teamRepo: TeamRepository;
  let syncLogRepo: SyncLogRepository;
  let provider: FakeWorkspaceProvider;

  beforeEach(async () => {
    process.env.WORKSPACE_SYNC_DELAY_MS = "0";
    tempDir = await mkdtemp(join(tmpdir(), "mailbox-rules-test-"));
    dbPath = join(tempDir, "mailbox.db");
    contactRepo = new ContactRepository(dbPath);
    teamRepo = new TeamRepository(dbPath);
    syncLogRepo = new SyncLogRepository(dbPath);
    provider = new FakeWorkspaceProvider();
  });

  afterEach(async () => {
    closeSqliteDatabase(dbPath);
    await rm(tempDir, { recursive: true, force: true });
  });

  it("creates contact without teamId into SEM-EQUIPE without creating a Workspace group", async () => {
    const service = new CreateContactService(contactRepo, teamRepo, provider);
    const contact = await service.execute({
      code: "CLI-01",
      name: "Joao Silva",
      email: "joao@externo.com"
    });

    assert.equal(contact.displayName, "CLI-01 - Joao Silva");
    assert.equal(provider.directory.has("joao@externo.com"), true);
    assert.equal(provider.groups.size, 0);

    const team = await teamRepo.findById(contact.teamId!);
    assert.equal(team?.name, LOCAL_ONLY_TEAM_NAME);
  });

  it("rolls back directory creation even when group removal fails during rollback", async () => {
    const team = await new CreateTeamService(teamRepo).execute({ name: "Comercial" });
    provider.failOn.addContactToGroup = new AppError("Falha no grupo", 502);
    provider.failOn.removeContactFromGroup = new AppError("Falha ao remover", 502);

    const service = new CreateContactService(contactRepo, teamRepo, provider);
    await assert.rejects(
      () => service.execute({ code: "102", name: "Maria", email: "maria@externo.com", teamId: team.id }),
      /Falha no grupo/
    );

    assert.equal(provider.directory.has("maria@externo.com"), false);
    assert.equal((await contactRepo.findAll()).length, 0);
  });

  it("exposes divergence details on delete/update and allows forceLocal reconciliation when deleted externally", async () => {
    const team = await new CreateTeamService(teamRepo).execute({ name: "Suporte" });
    const created = await new CreateContactService(contactRepo, teamRepo, provider).execute({
      code: "201",
      name: "Ana",
      email: "ana@externo.com",
      teamId: team.id
    });

    // Simulate external deletion in Google Admin Console
    provider.directory.delete("ana@externo.com");

    await assert.rejects(
      () => new UpdateContactService(contactRepo, teamRepo, provider).execute(created.id, { name: "Ana Paula" }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        assert.equal((error.details as { code?: string })?.code, "WORKSPACE_CONTACT_NOT_FOUND");
        return true;
      }
    );

    await assert.rejects(
      () => new DeleteContactService(contactRepo, teamRepo, provider, syncLogRepo).execute(created.id),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal((error.details as { canForceLocal?: boolean })?.canForceLocal, true);
        return true;
      }
    );

    await new DeleteContactService(contactRepo, teamRepo, provider, syncLogRepo).execute(created.id, {
      forceLocal: true
    });
    assert.equal(await contactRepo.findById(created.id), undefined);
    assert.equal(provider.groups.get("Suporte")?.has("ana@externo.com"), false);
  });

  it("checks team members before deletion and deletes ONLY the group while moving local contacts to SEM-EQUIPE", async () => {
    const team = await new CreateTeamService(teamRepo).execute({ name: "Operacoes" });
    const contact = await new CreateContactService(contactRepo, teamRepo, provider).execute({
      code: "301",
      name: "Bruno",
      email: "bruno@externo.com",
      teamId: team.id
    });

    const deleteTeam = new DeleteTeamService(teamRepo, contactRepo, provider);
    const check = await deleteTeam.checkDeletion(team.id);
    assert.equal(check.hasMembers, true);
    assert.equal(check.localContacts.length, 1);
    assert.deepEqual(check.workspaceMembers, ["bruno@externo.com"]);

    await assert.rejects(() => deleteTeam.execute(team.id), /possui membros vinculados/);

    await deleteTeam.execute(team.id, { confirmWithMembers: true });
    assert.equal(await teamRepo.findById(team.id), undefined);
    assert.equal(provider.groups.has("Operacoes"), false);
    // Directory contact MUST still exist!
    assert.equal(provider.directory.has("bruno@externo.com"), true);

    const movedContact = await contactRepo.findById(contact.id);
    assert.ok(movedContact);
    const noTeam = await teamRepo.findById(movedContact.teamId!);
    assert.equal(noTeam?.name, LOCAL_ONLY_TEAM_NAME);

    // SEM-EQUIPE cannot be deleted
    await assert.rejects(() => deleteTeam.execute(noTeam!.id, { confirmWithMembers: true }), /SEM-EQUIPE/);
  });

  it("transfers all contacts between teams in Workspace, logs each transfer, and optionally deletes source team", async () => {
    const teamA = await new CreateTeamService(teamRepo).execute({ name: "Vendas Antiga" });
    const teamB = await new CreateTeamService(teamRepo).execute({ name: "Vendas Nova" });

    const c1 = await new CreateContactService(contactRepo, teamRepo, provider).execute({
      code: "401",
      name: "Carlos",
      email: "carlos@externo.com",
      teamId: teamA.id
    });
    const c2 = await new CreateContactService(contactRepo, teamRepo, provider).execute({
      code: "402",
      name: "Daniela",
      email: "daniela@externo.com",
      teamId: teamA.id
    });

    const transferService = new TransferTeamContactsService(teamRepo, contactRepo, provider, syncLogRepo);
    const result = await transferService.execute({
      sourceTeamId: teamA.id,
      targetTeamId: teamB.id,
      deleteSourceTeam: true
    });

    assert.equal(result.total, 2);
    assert.equal(result.transferred, 2);
    assert.equal(result.failed, 0);
    assert.equal(result.sourceTeamDeleted, true);

    assert.equal(provider.groups.has("Vendas Antiga"), false);
    assert.equal(provider.groups.get("Vendas Nova")?.has("carlos@externo.com"), true);
    assert.equal(provider.groups.get("Vendas Nova")?.has("daniela@externo.com"), true);
    assert.equal((await contactRepo.findById(c1.id))?.teamId, teamB.id);
    assert.equal((await contactRepo.findById(c2.id))?.teamId, teamB.id);
    assert.equal(await teamRepo.findById(teamA.id), undefined);

    const logs = await syncLogRepo.findAll();
    assert.equal(logs.filter((l) => l.action === "transferContact" && l.status === "success").length, 2);
  });

  it("blocks creating SEM-EQUIPE manually", async () => {
    await assert.rejects(
      () => new CreateTeamService(teamRepo).execute({ name: "SEM-EQUIPE" }),
      /SEM-EQUIPE/
    );
  });
});
