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

    contact.update(input);
    await this.syncGroupMembershipChange(previousContact, contact, previousTeam, nextTeam);

    return this.contactRepository.update(contact);
  }

  private async syncGroupMembershipChange(
    previousContact: Contact,
    nextContact: Contact,
    previousTeam?: Team,
    nextTeam?: Team
  ): Promise<void> {
    const emailChanged = previousContact.email !== nextContact.email;
    const teamChanged = previousTeam?.id !== nextTeam?.id;

    if (!emailChanged && !teamChanged) {
      return;
    }

    if (previousTeam && !isLocalOnlyTeam(previousTeam.name)) {
      await this.googleContactsProvider.removeContactFromLabel(previousContact, previousTeam.name);
    }

    if (!nextTeam || isLocalOnlyTeam(nextTeam.name)) {
      return;
    }

    try {
      await this.googleContactsProvider.addContactToLabel(nextContact, nextTeam.name);
    } catch (error) {
      if (previousTeam && !isLocalOnlyTeam(previousTeam.name)) {
        await this.googleContactsProvider.addContactToLabel(previousContact, previousTeam.name);
      }

      throw error;
    }
  }
}
