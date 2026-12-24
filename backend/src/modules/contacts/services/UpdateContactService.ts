import { AppError } from "../../../shared/errors/AppError.js";
import { createGoogleContactsProvider } from "../../google/providers/createGoogleContactsProvider.js";
import type { GoogleContactsProvider } from "../../google/providers/GoogleContactsProvider.js";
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
};

export class UpdateContactService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly googleContactsProvider: GoogleContactsProvider = createGoogleContactsProvider()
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

    const nextCode = input.code !== undefined ? input.code.trim() : previousContact.code;
    const nextName = input.name !== undefined ? input.name.trim() : previousContact.name;
    const nextEmail = input.email !== undefined ? input.email.trim().toLowerCase() : previousContact.email;
    const directoryFieldsChanged =
      nextCode !== previousContact.code ||
      nextName !== previousContact.name ||
      nextEmail !== previousContact.email;
    const emailChanged = nextEmail !== previousContact.email;
    const teamChanged = previousTeam?.id !== nextTeam?.id;

    if (!directoryFieldsChanged && !teamChanged) {
      return contact;
    }

    await this.ensureContactExistsInWorkspace(previousContact, previousTeam);

    if (emailChanged) {
      if (await this.googleContactsProvider.contactExists(nextEmail)) {
        throw new AppError("Ja existe um contato com este e-mail no diretorio do Google Workspace", 409);
      }
    }

    contact.update(input);
    const membershipChanged = emailChanged || teamChanged;
    let directoryUpdated = false;
    let membershipUpdated = false;

    try {
      if (directoryFieldsChanged) {
        const result = await this.googleContactsProvider.updateContact(previousContact, contact);
        directoryUpdated = true;
        contact.update({
          googleResourceName: result.resourceName ?? contact.googleResourceName,
          lastSyncedAt: new Date().toISOString()
        });
      }

      if (membershipChanged) {
        await this.syncGroupMembershipChange(previousContact, contact, previousTeam, nextTeam);
        membershipUpdated = true;
        if (nextTeam && !isLocalOnlyTeam(nextTeam.name) && !nextTeam.googleGroupName) {
          nextTeam.update({ googleGroupName: nextTeam.name });
          await this.teamRepository.update(nextTeam);
        }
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
      throw new AppError("Contato nao encontrado no diretorio do Google Workspace", 409, {
        code: "WORKSPACE_CONTACT_NOT_FOUND",
        contactId: contact.id,
        email: contact.email,
        canResync: true,
        canDeleteLocal: true
      });
    }

    if (team && !isLocalOnlyTeam(team.name)) {
      const belongsToGroup = await this.googleContactsProvider.contactBelongsToGroup(contact, team.name);
      if (!belongsToGroup) {
        throw new AppError(`Contato nao encontrado no grupo da equipe ${team.name}`, 409, {
          code: "WORKSPACE_GROUP_MEMBERSHIP_MISMATCH",
          contactId: contact.id,
          email: contact.email,
          teamName: team.name,
          canResync: true,
          canDeleteLocal: true
        });
      }
    }
  }

  private async syncGroupMembershipChange(
    previousContact: Contact,
    nextContact: Contact,
    previousTeam?: Team,
    nextTeam?: Team
  ): Promise<void> {
    let removedFromPrevious = false;
    let addedToNext = false;

    try {
      if (previousTeam && !isLocalOnlyTeam(previousTeam.name)) {
        await this.googleContactsProvider.removeContactFromGroup(previousContact, previousTeam.name);
        removedFromPrevious = true;
      }

      if (nextTeam && !isLocalOnlyTeam(nextTeam.name)) {
        await this.googleContactsProvider.addContactToGroup(nextContact, nextTeam.name);
        addedToNext = true;
      }
    } catch (error) {
      if (addedToNext && nextTeam && !isLocalOnlyTeam(nextTeam.name)) {
        try {
          await this.googleContactsProvider.removeContactFromGroup(nextContact, nextTeam.name);
        } catch {
          // Continua a compensacao tentando restaurar o grupo anterior.
        }
      }
      if (removedFromPrevious && previousTeam && !isLocalOnlyTeam(previousTeam.name)) {
        try {
          await this.googleContactsProvider.addContactToGroup(previousContact, previousTeam.name);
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
    if (nextTeam && !isLocalOnlyTeam(nextTeam.name)) {
      try {
        await this.googleContactsProvider.removeContactFromGroup(nextContact, nextTeam.name);
      } catch {
        // Continua a compensacao tentando restaurar o grupo anterior.
      }
    }
    if (previousTeam && !isLocalOnlyTeam(previousTeam.name)) {
      try {
        await this.googleContactsProvider.addContactToGroup(previousContact, previousTeam.name);
      } catch {
        // Preserva o erro original; a falha de compensacao fica para reconciliacao manual.
      }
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
