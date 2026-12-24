import { AppError } from "../../../shared/errors/AppError.js";
import { createGoogleContactsProvider } from "../../google/providers/createGoogleContactsProvider.js";
import type { GoogleContactsProvider } from "../../google/providers/GoogleContactsProvider.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import type { Contact } from "../entities/Contact.js";
import { ContactRepository } from "../repositories/ContactRepository.js";

export type DeleteContactOptions = {
  forceLocal?: boolean;
};

export class DeleteContactService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly googleContactsProvider: GoogleContactsProvider = createGoogleContactsProvider(),
    private readonly syncLogRepository = new SyncLogRepository()
  ) {}

  async execute(id: string, options: DeleteContactOptions = {}): Promise<void> {
    const contact = await this.contactRepository.findById(id);
    if (!contact) {
      throw new AppError("Contato nao encontrado", 404);
    }

    const team = contact.teamId ? await this.teamRepository.findById(contact.teamId) : undefined;
    if (contact.teamId && !team) {
      throw new AppError("Equipe atual do contato nao encontrada", 409);
    }

    const existsInDirectory = await this.googleContactsProvider.contactExists(contact.email);
    const belongsToGroup =
      team && !isLocalOnlyTeam(team.name)
        ? await this.googleContactsProvider.contactBelongsToGroup(contact, team.name)
        : false;

    if (!existsInDirectory && !options.forceLocal) {
      throw new AppError("Contato nao encontrado no diretorio do Google Workspace", 409, {
        code: "WORKSPACE_CONTACT_NOT_FOUND",
        contactId: contact.id,
        email: contact.email,
        canForceLocal: true
      });
    }

    if (team && !isLocalOnlyTeam(team.name) && existsInDirectory && !belongsToGroup && !options.forceLocal) {
      throw new AppError(`Contato nao encontrado no grupo da equipe ${team.name}`, 409, {
        code: "WORKSPACE_GROUP_MEMBERSHIP_MISMATCH",
        contactId: contact.id,
        email: contact.email,
        teamName: team.name,
        canForceLocal: true
      });
    }

    let removedFromGroup = false;
    let deletedFromDirectory = false;

    try {
      if (team && !isLocalOnlyTeam(team.name) && belongsToGroup) {
        await this.googleContactsProvider.removeContactFromGroup(contact, team.name);
        removedFromGroup = true;
      }

      if (existsInDirectory) {
        await this.googleContactsProvider.deleteContactStrict(contact);
        deletedFromDirectory = true;
      }

      await this.contactRepository.delete(id);

      if (!existsInDirectory) {
        await this.syncLogRepository
          .save(
            new SyncLog({
              action: "deleteContact",
              status: "success",
              message: `Contato ${contact.displayName} removido localmente (ja nao existia no Google Workspace)`,
              metadata: {
                contactId: contact.id,
                email: contact.email,
                reconciled: true
              }
            })
          )
          .catch(() => undefined);
      }
    } catch (error) {
      await this.rollbackDelete(contact, team?.name, removedFromGroup, deletedFromDirectory);
      throw error;
    }
  }

  private async rollbackDelete(
    contact: Contact,
    teamName: string | undefined,
    removedFromGroup: boolean,
    deletedFromDirectory: boolean
  ): Promise<void> {
    if (deletedFromDirectory) {
      try {
        await this.googleContactsProvider.syncContact(contact);
      } catch {
        // Continua para tentar restaurar a associacao ao grupo.
      }
    }

    if (removedFromGroup && teamName && !isLocalOnlyTeam(teamName)) {
      try {
        await this.googleContactsProvider.addContactToGroup(contact, teamName);
      } catch {
        // Preserva o erro original; a falha de compensacao fica para reconciliacao manual.
      }
    }
  }
}
