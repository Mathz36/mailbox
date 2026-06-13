import { google, type people_v1 } from "googleapis";
import { AppError } from "../../../shared/errors/AppError.js";
import type { Contact } from "../../contacts/entities/Contact.js";
import type { Team } from "../../teams/entities/Team.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { GoogleOAuthService } from "../services/GoogleOAuthService.js";
import type { GoogleContactsProvider, GoogleContactSyncResult } from "./GoogleContactsProvider.js";

export class GooglePeopleContactsProvider implements GoogleContactsProvider {
  constructor(
    private readonly oauthService = new GoogleOAuthService(),
    private readonly syncLogRepository = new SyncLogRepository()
  ) {}

  async syncContact(contact: Contact): Promise<GoogleContactSyncResult> {
    const people = await this.people();

    const personBody: people_v1.Schema$Person = {
      names: [{ givenName: contact.displayName }],
      emailAddresses: [{ value: contact.email }]
    };

    const resourceName = await this.resolveContactResourceName(contact);

    if (resourceName) {
      const updatedResourceName = await this.tryUpdateContact(resourceName, personBody);

      if (updatedResourceName) {
        await this.log("syncContact", `Contato ${contact.displayName} atualizado no Google`, {
          contactId: contact.id,
          resourceName: updatedResourceName
        });

        return { resourceName: updatedResourceName };
      }
    }

    const created = await people.people.createContact({
      requestBody: personBody
    });

    await this.log("syncContact", `Contato ${contact.displayName} criado no Google`, {
      contactId: contact.id,
      resourceName: created.data.resourceName
    });

    return { resourceName: created.data.resourceName ?? undefined };
  }

  async deleteContact(contact: Contact): Promise<void> {
    if (!contact.googleResourceName || contact.googleResourceName.startsWith("mock/")) {
      return;
    }

    const people = await this.people();

    try {
      await people.people.deleteContact({
        resourceName: contact.googleResourceName
      });
    } catch (error) {
      if ((error as { code?: number }).code === 404) {
        return;
      }

      throw error;
    }

    await this.log("deleteContact", `Contato ${contact.displayName} excluído do Google`, {
      contactId: contact.id,
      resourceName: contact.googleResourceName
    });
  }

  async syncTeamLabel(team: Team): Promise<void> {
    await this.ensureContactGroup(team.name);
    await this.log("syncTeamLabel", `Marcador ${team.name} sincronizado no Google`, {
      teamId: team.id,
      labelName: team.name
    });
  }

  async addContactToLabel(contact: Contact, labelName: string): Promise<void> {
    if (!contact.googleResourceName || contact.googleResourceName.startsWith("mock/")) {
      throw new AppError("O contato precisa ser sincronizado com o Google antes de entrar em um marcador", 400);
    }

    if (labelName === "Everyone") {
      await this.log("addContactToLabel", `Contato ${contact.displayName} disponível no Google Contatos`, {
        contactId: contact.id,
        labelName
      });
      return;
    }

    const people = await this.people();
    const group = await this.ensureContactGroup(labelName);

    await people.contactGroups.members.modify({
      resourceName: group.resourceName!,
      requestBody: {
        resourceNamesToAdd: [contact.googleResourceName]
      }
    });

    await this.log("addContactToLabel", `Contato ${contact.displayName} adicionado ao marcador ${labelName} no Google`, {
      contactId: contact.id,
      labelName,
      groupResourceName: group.resourceName
    });
  }

  async removeContactFromLabel(contact: Contact, labelName: string): Promise<void> {
    if (!contact.googleResourceName || contact.googleResourceName.startsWith("mock/") || labelName === "Everyone") {
      return;
    }

    const people = await this.people();
    const group = await this.findContactGroup(labelName);

    if (!group?.resourceName) {
      return;
    }

    await people.contactGroups.members.modify({
      resourceName: group.resourceName,
      requestBody: {
        resourceNamesToRemove: [contact.googleResourceName]
      }
    });

    await this.log("removeContactFromLabel", `Contato ${contact.displayName} removido do marcador ${labelName} no Google`, {
      contactId: contact.id,
      labelName,
      groupResourceName: group.resourceName
    });
  }

  private async people(): Promise<people_v1.People> {
    const auth = await this.oauthService.getAuthorizedClient();
    return google.people({ version: "v1", auth: auth as never });
  }

  private async resolveContactResourceName(contact: Contact): Promise<string | undefined> {
    const existing = await this.findContactByEmail(contact.email);
    if (existing?.resourceName) {
      return existing.resourceName;
    }

    if (contact.googleResourceName && !contact.googleResourceName.startsWith("mock/")) {
      return contact.googleResourceName;
    }

    return undefined;
  }

  private async tryUpdateContact(
    resourceName: string,
    personBody: people_v1.Schema$Person
  ): Promise<string | undefined> {
    const people = await this.people();

    try {
      const current = await people.people.get({
        resourceName,
        personFields: "names,emailAddresses,metadata"
      });

      const updated = await people.people.updateContact({
        resourceName,
        updatePersonFields: "names,emailAddresses",
        requestBody: {
          ...personBody,
          etag: current.data.etag
        }
      });

      return updated.data.resourceName ?? undefined;
    } catch (error) {
      if ((error as { code?: number }).code === 404) {
        return undefined;
      }

      throw error;
    }
  }

  private async findContactByEmail(email: string): Promise<people_v1.Schema$Person | undefined> {
    const people = await this.people();
    let pageToken: string | undefined;

    do {
      const response = await people.people.connections.list({
        resourceName: "people/me",
        pageSize: 1000,
        pageToken,
        personFields: "names,emailAddresses"
      });

      const found = response.data.connections?.find((person) =>
        person.emailAddresses?.some((item) => item.value?.toLowerCase() === email.toLowerCase())
      );

      if (found) {
        return found;
      }

      pageToken = response.data.nextPageToken ?? undefined;
    } while (pageToken);

    return undefined;
  }

  private async ensureContactGroup(name: string): Promise<people_v1.Schema$ContactGroup> {
    const people = await this.people();
    const existing = await this.findContactGroup(name);
    if (existing?.resourceName) {
      return existing;
    }

    const created = await people.contactGroups.create({
      requestBody: {
        contactGroup: { name }
      }
    });

    if (!created.data.resourceName) {
      throw new AppError(`Não foi possível criar o marcador ${name} no Google`, 500);
    }

    return created.data;
  }

  private async findContactGroup(name: string): Promise<people_v1.Schema$ContactGroup | undefined> {
    const people = await this.people();
    const groups = await people.contactGroups.list({
      pageSize: 1000,
      groupFields: "name,groupType"
    });

    return groups.data.contactGroups?.find((group) => group.name === name);
  }

  private async log(action: string, message: string, metadata?: Record<string, unknown>): Promise<void> {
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
