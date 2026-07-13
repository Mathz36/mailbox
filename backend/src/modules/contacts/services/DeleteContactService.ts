import { AppError } from "../../../shared/errors/AppError.js";
import { createGoogleContactsProvider } from "../../google/providers/createGoogleContactsProvider.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { ContactRepository } from "../repositories/ContactRepository.js";

export class DeleteContactService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly googleContactsProvider = createGoogleContactsProvider()
  ) {}

  async execute(id: string): Promise<void> {
    const contact = await this.contactRepository.findById(id);
    if (!contact) {
      throw new AppError("Contato nao encontrado", 404);
    }

    if (contact.teamId) {
      const team = await this.teamRepository.findById(contact.teamId);
      if (team && !isLocalOnlyTeam(team.name)) {
        await this.googleContactsProvider.removeContactFromLabel(contact, team.name);
      }
    }

    await this.googleContactsProvider.deleteContact(contact);
    await this.contactRepository.delete(id);
  }
}
