import { AppError } from "../../../shared/errors/AppError.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import type { GoogleContactsProvider } from "../providers/GoogleContactsProvider.js";
import { createGoogleContactsProvider } from "../providers/createGoogleContactsProvider.js";

export class SyncContactService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly provider: GoogleContactsProvider = createGoogleContactsProvider(),
    private readonly syncLogRepository = new SyncLogRepository()
  ) {}

  async execute(id: string) {
    const contact = await this.contactRepository.findById(id);
    if (!contact) {
      throw new AppError("Contato nao encontrado", 404);
    }

    try {
      const result = await this.provider.syncContact(contact);
      contact.update({
        lastSyncedAt: new Date().toISOString(),
        googleResourceName: result.resourceName ?? contact.googleResourceName
      });
      await this.contactRepository.update(contact);

      if (contact.teamId) {
        const team = await this.teamRepository.findById(contact.teamId);
        if (team && !isLocalOnlyTeam(team.name)) {
          await this.provider.addContactToGroup(contact, team.name);
          if (!team.googleGroupName) {
            team.update({ googleGroupName: team.name });
            await this.teamRepository.update(team);
          }
        }
      }

      return contact;
    } catch (error) {
      await this.syncLogRepository
        .save(
          new SyncLog({
            action: "syncContact",
            status: "error",
            message: `Falha ao sincronizar contato ${contact.displayName}: ${error instanceof Error ? error.message : "Erro inesperado"}`,
            metadata: {
              contactId: contact.id,
              email: contact.email
            }
          })
        )
        .catch(() => undefined);
      throw error;
    }
  }
}
