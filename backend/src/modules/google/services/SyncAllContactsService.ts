import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { SyncContactService } from "./SyncContactService.js";

export type SyncAllContactsResult = {
  total: number;
  synced: number;
  failed: number;
  errors: Array<{ contactId: string; email: string; message: string }>;
};

export class SyncAllContactsService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly syncContactService = new SyncContactService()
  ) {}

  async execute(): Promise<SyncAllContactsResult> {
    const contacts = await this.contactRepository.findAll();
    const activeContacts = contacts.filter((contact) => contact.active);
    const errors: SyncAllContactsResult["errors"] = [];
    let synced = 0;

    for (const contact of activeContacts) {
      try {
        await this.syncContactService.execute(contact.id);
        synced += 1;
      } catch (error) {
        errors.push({
          contactId: contact.id,
          email: contact.email,
          message: error instanceof Error ? error.message : "Erro inesperado"
        });
      }
    }

    return {
      total: activeContacts.length,
      synced,
      failed: errors.length,
      errors
    };
  }
}
