import { AppError } from "../../../shared/errors/AppError.js";
import { createGoogleContactsProvider } from "../../google/providers/createGoogleContactsProvider.js";
import type { GoogleContactsProvider } from "../../google/providers/GoogleContactsProvider.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { EnsureLocalOnlyTeamService } from "../../teams/services/EnsureLocalOnlyTeamService.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { Contact } from "../entities/Contact.js";
import { ContactRepository } from "../repositories/ContactRepository.js";

type CreateContactInput = {
  code: string;
  name: string;
  email: string;
  teamId?: string;
  active?: boolean;
};

export class CreateContactService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly googleContactsProvider: GoogleContactsProvider = createGoogleContactsProvider()
  ) {}

  async execute(input: CreateContactInput) {
    await this.ensureUnique(input.code, input.email);

    const teamId = input.teamId ?? (await new EnsureLocalOnlyTeamService(this.teamRepository).execute()).id;

    const team = await this.teamRepository.findById(teamId);
    if (!team) {
      throw new AppError("Equipe nao encontrada", 404);
    }

    const contact = new Contact({ ...input, teamId });
    if (await this.googleContactsProvider.contactExists(contact.email)) {
      throw new AppError("Ja existe um contato com este e-mail no diretorio do Google Workspace", 409);
    }

    let createdInDirectory = false;

    try {
      const result = await this.googleContactsProvider.syncContact(contact);
      createdInDirectory = true;
      contact.update({
        googleResourceName: result.resourceName,
        lastSyncedAt: new Date().toISOString()
      });

      if (!isLocalOnlyTeam(team.name)) {
        await this.googleContactsProvider.addContactToLabel(contact, team.name);
      }

      return await this.contactRepository.save(contact);
    } catch (error) {
      if (createdInDirectory) {
        await this.rollbackDirectoryCreation(contact, team.name);
      }
      throw error;
    }
  }

  private async rollbackDirectoryCreation(contact: Contact, teamName: string): Promise<void> {
    try {
      if (!isLocalOnlyTeam(teamName)) {
        await this.googleContactsProvider.removeContactFromLabel(contact, teamName);
      }
      await this.googleContactsProvider.deleteContact(contact);
    } catch {
      // Preserva o erro original; a falha de compensacao fica para reconciliacao manual.
    }
  }

  private async ensureUnique(code: string, email: string): Promise<void> {
    if (await this.contactRepository.findByCode(code)) {
      throw new AppError("Codigo do contato ja existe", 409);
    }

    if (await this.contactRepository.findByEmail(email)) {
      throw new AppError("E-mail do contato ja existe", 409);
    }
  }
}
