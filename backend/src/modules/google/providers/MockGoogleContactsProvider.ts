import type { Contact } from "../../contacts/entities/Contact.js";
import type { Team } from "../../teams/entities/Team.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import type { GoogleContactsProvider, GoogleContactSyncResult } from "./GoogleContactsProvider.js";

export class MockGoogleContactsProvider implements GoogleContactsProvider {
  constructor(private readonly syncLogRepository = new SyncLogRepository()) {}

  async syncContact(contact: Contact): Promise<GoogleContactSyncResult> {
    await this.log("syncContact", `Contato ${contact.displayName} sincronizado`, {
      contactId: contact.id,
      email: contact.email
    });

    return { resourceName: contact.googleResourceName ?? `mock/people/${contact.id}` };
  }

  async deleteContact(contact: Contact): Promise<void> {
    await this.log("deleteContact", `Contato ${contact.displayName} excluído do Google`, {
      contactId: contact.id,
      email: contact.email
    });
  }

  async syncTeamLabel(team: Team): Promise<void> {
    await this.log("syncTeamLabel", `Marcador da equipe ${team.name} sincronizado`, {
      teamId: team.id,
      labelName: team.googleLabelName ?? team.name
    });
  }

  async addContactToLabel(contact: Contact, labelName: string): Promise<void> {
    await this.log("addContactToLabel", `Contato ${contact.displayName} adicionado ao marcador ${labelName}`, {
      contactId: contact.id,
      labelName
    });
  }

  async removeContactFromLabel(contact: Contact, labelName: string): Promise<void> {
    await this.log("removeContactFromLabel", `Contato ${contact.displayName} removido do marcador ${labelName}`, {
      contactId: contact.id,
      labelName
    });
  }

  private async log(action: string, message: string, metadata?: Record<string, unknown>): Promise<void> {
    console.log(`[MockGoogleContactsProvider] ${message}`);
    await this.syncLogRepository.save(
      new SyncLog({
        action,
        status: "success",
        message,
        metadata
      })
    );
  }
}
