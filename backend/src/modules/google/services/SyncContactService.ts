import { AppError } from "../../../shared/errors/AppError.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { createGoogleContactsProvider } from "../providers/createGoogleContactsProvider.js";

export class SyncContactService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly provider = createGoogleContactsProvider()
  ) {}

  async execute(id: string) {
    const contact = await this.contactRepository.findById(id);
    if (!contact) {
      throw new AppError("Contato nao encontrado", 404);
    }

    const result = await this.provider.syncContact(contact);
    contact.update({
      lastSyncedAt: new Date().toISOString(),
      googleResourceName: result.resourceName ?? contact.googleResourceName
    });
    await this.contactRepository.update(contact);

    await this.provider.addContactToLabel(contact, "Everyone");

    if (contact.teamId) {
      const team = await this.teamRepository.findById(contact.teamId);
      if (team && !isLocalOnlyTeam(team.name)) await this.provider.addContactToLabel(contact, team.name);
    }

    return contact;
  }
}
