import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Contact } from "../src/modules/contacts/entities/Contact.js";
import { ContactRepository } from "../src/modules/contacts/repositories/ContactRepository.js";
import { CreateContactService } from "../src/modules/contacts/services/CreateContactService.js";
import { DeleteContactService } from "../src/modules/contacts/services/DeleteContactService.js";
import { UpdateContactService } from "../src/modules/contacts/services/UpdateContactService.js";
import type { GoogleContactsProvider, GoogleDirectoryContact } from "../src/modules/google/providers/GoogleContactsProvider.js";
import { LOCAL_ONLY_TEAM_NAME } from "../src/modules/teams/constants/localOnlyTeam.js";
import { Team } from "../src/modules/teams/entities/Team.js";
import { TeamRepository } from "../src/modules/teams/repositories/TeamRepository.js";
import { CreateTeamService } from "../src/modules/teams/services/CreateTeamService.js";
import { DeleteTeamService } from "../src/modules/teams/services/DeleteTeamService.js";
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

describe("Contacts and Teams business rules", () => {
  let tempDir: string;
  let contactRepo: ContactRepository;
  let teamRepo: TeamRepository;
  let provider: FakeWorkspaceProvider;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "mailbox-rules-test-"));
    contactRepo = new ContactRepository(join(tempDir, "contacts.json"));
    teamRepo = new TeamRepository(join(tempDir, "teams.json"));
    provider = new FakeWorkspaceProvider();
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("creates contact without teamId into SEM-EQUIPE without creating a Workspace group", async () => {
    const service = new CreateContactService(contactRepo, teamRepo, provider);
    const contact = await service.execute({
      code: "101",
      name: "Joao Silva",
      email: "joao@externo.com"
    });

    assert.equal(contact.displayName, "101 - Joao Silva");
    assert.equal(provider.directory.has("joao@externo.com"), true);
    assert.equal(provider.groups.size, 0);

    const team = await teamRepo.findById(contact.teamId!);
    assert.equal(team?.name, LOCAL_ONLY_TEAM_NAME);
    assert.equal(team?.active, false);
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

  it("allows deactivating a contact locally without calling Workspace and preserves teamId", async () => {
    const team = await new CreateTeamService(teamRepo).execute({ name: "Financeiro" });
    const contact = await contactRepo.save(
      new Contact({ code: "201", name: "Ana", email: "ana@externo.com", teamId: team.id, active: true })
    );

    // Contact is NOT in Workspace directory, yet active-only change must succeed locally.
    const updated = await new UpdateContactService(contactRepo, teamRepo, provider).execute(contact.id, {
      active: false,
      teamId: undefined
    });

    assert.equal(updated.active, false);
    assert.equal(updated.teamId, team.id);
  });

  it("moves contact between groups in Workspace when team changes and rolls back on failure", async () => {
    const teamA = await new CreateTeamService(teamRepo).execute({ name: "Vendas" });
    const teamB = await new CreateTeamService(teamRepo).execute({ name: "Suporte" });
    const created = await new CreateContactService(contactRepo, teamRepo, provider).execute({
      code: "301",
      name: "Carlos",
      email: "carlos@externo.com",
      teamId: teamA.id
    });

    assert.equal(provider.groups.get("Vendas")?.has("carlos@externo.com"), true);

    await new UpdateContactService(contactRepo, teamRepo, provider).execute(created.id, {
      name: "Carlos Eduardo",
      teamId: teamB.id
    });

    assert.equal(provider.groups.get("Vendas")?.has("carlos@externo.com"), false);
    assert.equal(provider.groups.get("Suporte")?.has("carlos@externo.com"), true);
    assert.equal(provider.directory.get("carlos@externo.com")?.displayName, "301 - Carlos Eduardo");
  });

  it("deletes contact from Workspace first and removes locally", async () => {
    const team = await new CreateTeamService(teamRepo).execute({ name: "TI" });
    const created = await new CreateContactService(contactRepo, teamRepo, provider).execute({
      code: "401",
      name: "Lucas",
      email: "lucas@externo.com",
      teamId: team.id
    });

    await new DeleteContactService(contactRepo, teamRepo, provider).execute(created.id);
    assert.equal(provider.directory.has("lucas@externo.com"), false);
    assert.equal(provider.groups.get("TI")?.has("lucas@externo.com"), false);
    assert.equal((await contactRepo.findAll()).length, 0);
  });

  it("allows deleting an unsynced or inactive local team, but blocks deleting teams with contacts or SEM-EQUIPE", async () => {
    const inactiveLocalTeam = await new CreateTeamService(teamRepo).execute({ name: "Rascunho", active: false });
    await new DeleteTeamService(teamRepo, contactRepo, provider).execute(inactiveLocalTeam.id);
    assert.equal(await teamRepo.findById(inactiveLocalTeam.id), undefined);

    const activeTeam = await new CreateTeamService(teamRepo).execute({ name: "Operacoes", active: true });
    await new CreateContactService(contactRepo, teamRepo, provider).execute({
      code: "501",
      name: "Bruno",
      email: "bruno@externo.com",
      teamId: activeTeam.id
    });

    await assert.rejects(
      () => new DeleteTeamService(teamRepo, contactRepo, provider).execute(activeTeam.id),
      /Nao e possivel excluir uma equipe com contatos vinculados/
    );

    const noTeam = await teamRepo.save(new Team({ name: LOCAL_ONLY_TEAM_NAME, active: false }));
    await assert.rejects(
      () => new DeleteTeamService(teamRepo, contactRepo, provider).execute(noTeam.id),
      /SEM-EQUIPE/
    );
  });
});
