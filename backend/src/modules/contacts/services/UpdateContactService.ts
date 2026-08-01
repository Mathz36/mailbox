import { AppError } from "../../../shared/errors/AppError.js";
import { createGoogleContactsProvider } from "../../google/providers/createGoogleContactsProvider.js";
import type { Team } from "../../teams/entities/Team.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { Contact } from "../entities/Contact.js";
import { ContactRepository } from "../repositories/ContactRepository.js";

type UpdateContactInput = {
  code?: string;
  name?: string;
  email?: string;
  teamId?: string;
  active?: boolean;
};

export class UpdateContactService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly googleContactsProvider = createGoogleContactsProvider()
  ) {}

  async execute(id: string, input: UpdateContactInput) {
    const contact = await this.contactRepository.findById(id);
    if (!contact) {
      throw new AppError("Contato nao encontrado", 404);
    }

    const previousContact = new Contact(contact);
    const previousTeam = contact.teamId ? await this.teamRepository.findById(contact.teamId) : undefined;
    const nextTeam = input.teamId ? await this.teamRepository.findById(input.teamId) : previousTeam;

    if (contact.teamId && !previousTeam) {
      throw new AppError("Equipe atual do contato nao encontrada", 409);
    }

    if (input.teamId && !nextTeam) {
      throw new AppError("Equipe nao encontrada", 404);
    }

    if (input.code) {
      const existing = await this.contactRepository.findByCode(input.code);
      if (existing && existing.id !== id) {
        throw new AppError("Codigo do contato ja existe", 409);
      }
    }

    if (input.email) {
      const existing = await this.contactRepository.findByEmail(input.email);
      if (existing && existing.id !== id) {
        throw new AppError("E-mail do contato ja existe", 409);
      }
    }

    await this.ensureContactExistsInWorkspace(previousContact, previousTeam);

    if (input.email && input.email.trim().toLowerCase() !== previousContact.email) {
      if (await this.googleContactsProvider.contactExists(input.email)) {
        throw new AppError("Ja existe um contato com este e-mail no diretorio do Google Workspace", 409);
      }
    }

    contact.update(input);
    const emailChanged = previousContact.email !== contact.email;
    const teamChanged = previousTeam?.id !== nextTeam?.id;
    const membershipChanged = emailChanged || teamChanged;
    let directoryUpdated = false;
    let membershipUpdated = false;

    try {
      const result = await this.googleContactsProvider.updateContact(previousContact, contact);
      directoryUpdated = true;
      contact.update({
        googleResourceName: result.resourceName ?? contact.googleResourceName,
        lastSyncedAt: new Date().toISOString()
      });

      if (membershipChanged) {
        await this.syncGroupMembershipChange(previousContact, contact, previousTeam, nextTeam);
        membershipUpdated = true;
      }

      return await this.contactRepository.update(contact);
    } catch (error) {
      if (membershipUpdated) {
        await this.rollbackGroupMembership(previousContact, contact, previousTeam, nextTeam);
      }
      if (directoryUpdated) {
        await this.rollbackDirectoryUpdate(contact, previousContact);
      }
      throw error;
    }
  }

  private async ensureContactExistsInWorkspace(contact: Contact, team?: Team): Promise<void> {
    if (!(await this.googleContactsProvider.contactExists(contact.email))) {
      throw new AppError("Contato nao encontrado no diretorio do Google Workspace", 409);
    }

    if (team && !isLocalOnlyTeam(team.name)) {
      const belongsToGroup = await this.googleContactsProvider.contactBelongsToLabel(contact, team.name);
      if (!belongsToGroup) {
        throw new AppError(`Contato nao encontrado no grupo da equipe ${team.name}`, 409);
      }
    }
  }

  private async syncGroupMembershipChange(
    previousContact: Contact,
    nextContact: Contact,
    previousTeam?: Team,
    nextTeam?: Team
  ): Promise<void> {
    try {
      if (previousTeam && !isLocalOnlyTeam(previousTeam.name)) {
        await this.googleContactsProvider.removeContactFromLabel(previousContact, previousTeam.name);
      }

      if (nextTeam && !isLocalOnlyTeam(nextTeam.name)) {
        await this.googleContactsProvider.addContactToLabel(nextContact, nextTeam.name);
      }
    } catch (error) {
      if (nextTeam && !isLocalOnlyTeam(nextTeam.name)) {
        try {
          await this.googleContactsProvider.removeContactFromLabel(nextContact, nextTeam.name);
        } catch {
          // Continua a compensacao tentando restaurar o grupo anterior.
        }
      }
      if (previousTeam && !isLocalOnlyTeam(previousTeam.name)) {
        try {
          await this.googleContactsProvider.addContactToLabel(previousContact, previousTeam.name);
        } catch {
          // Preserva o erro original.
        }
      }

      throw error;
    }
  }

  private async rollbackGroupMembership(
    previousContact: Contact,
    nextContact: Contact,
    previousTeam?: Team,
    nextTeam?: Team
  ): Promise<void> {
    try {
      if (nextTeam && !isLocalOnlyTeam(nextTeam.name)) {
        await this.googleContactsProvider.removeContactFromLabel(nextContact, nextTeam.name);
      }
      if (previousTeam && !isLocalOnlyTeam(previousTeam.name)) {
        await this.googleContactsProvider.addContactToLabel(previousContact, previousTeam.name);
      }
    } catch {
      // Preserva o erro original; a falha de compensacao fica para reconciliacao manual.
    }
  }

  private async rollbackDirectoryUpdate(nextContact: Contact, previousContact: Contact): Promise<void> {
    try {
      await this.googleContactsProvider.updateContact(nextContact, previousContact);
    } catch {
      // Preserva o erro original; a falha de compensacao fica para reconciliacao manual.
    }
  }
}
