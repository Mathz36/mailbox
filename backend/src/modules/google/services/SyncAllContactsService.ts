import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { SyncContactService } from "./SyncContactService.js";
import {
  createSyncJob,
  enqueueWorkspaceOperation,
  getSyncDelayMs,
  sleep,
  type SyncJobSnapshot
} from "./WorkspaceSyncQueue.js";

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

  async execute(job?: SyncJobSnapshot): Promise<SyncAllContactsResult> {
    const run = async (): Promise<SyncAllContactsResult> => {
      const contacts = await this.contactRepository.findAll();
      const delayMs = getSyncDelayMs();
      const errors: SyncAllContactsResult["errors"] = [];
      let synced = 0;

      for (const [index, contact] of contacts.entries()) {
        const jobItem = job?.items.find((item) => item.id === contact.id);
        if (job && jobItem) {
          job.currentItem = jobItem.label;
          jobItem.status = "processing";
        }

        try {
          await this.syncContactService.execute(contact.id);
          synced += 1;
          if (job && jobItem) {
            jobItem.status = "success";
            job.succeeded += 1;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "Erro inesperado";
          errors.push({
            contactId: contact.id,
            email: contact.email,
            message
          });
          if (job && jobItem) {
            jobItem.status = "error";
            jobItem.message = message;
            job.failed += 1;
          }
        } finally {
          if (job) job.processed += 1;
        }

        if (delayMs > 0 && index < contacts.length - 1) {
          await sleep(delayMs);
        }
      }

      return {
        total: contacts.length,
        synced,
        failed: errors.length,
        errors
      };
    };

    return job ? run() : enqueueWorkspaceOperation(run);
  }

  async startJob(): Promise<SyncJobSnapshot> {
    const contacts = await this.contactRepository.findAll();
    return createSyncJob(
      "sync_contacts",
      "Sincronizar contatos no Google Workspace",
      contacts.map((contact) => ({ id: contact.id, label: `${contact.displayName} (${contact.email})` })),
      async (job) => {
        const result = await this.execute(job);
        return result as unknown as Record<string, unknown>;
      }
    );
  }
}
