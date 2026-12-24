import { AppError } from "../../../shared/errors/AppError.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { createGoogleContactsProvider } from "../../google/providers/createGoogleContactsProvider.js";
import type { GoogleContactsProvider } from "../../google/providers/GoogleContactsProvider.js";
import {
  createSyncJob,
  getSyncDelayMs,
  sleep,
  type SyncJobSnapshot
} from "../../google/services/WorkspaceSyncQueue.js";
import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { isLocalOnlyTeam } from "../constants/localOnlyTeam.js";
import { TeamRepository } from "../repositories/TeamRepository.js";
import { DeleteTeamService } from "./DeleteTeamService.js";

export type TransferTeamInput = {
  sourceTeamId: string;
  targetTeamId: string;
  deleteSourceTeam?: boolean;
};

export type TransferTeamResult = {
  sourceTeamId: string;
  sourceTeamName: string;
  targetTeamId: string;
  targetTeamName: string;
  total: number;
  transferred: number;
  failed: number;
  sourceTeamDeleted: boolean;
  errors: Array<{ contactId: string; email: string; message: string }>;
};

export class TransferTeamContactsService {
  constructor(
    private readonly teamRepository = new TeamRepository(),
    private readonly contactRepository = new ContactRepository(),
    private readonly provider: GoogleContactsProvider = createGoogleContactsProvider(),
    private readonly syncLogRepository = new SyncLogRepository()
  ) {}

  async startJob(input: TransferTeamInput): Promise<SyncJobSnapshot> {
    const { sourceTeam, targetTeam, contacts } = await this.validate(input);

    return createSyncJob(
      "transfer_team",
      `Transferir contatos: ${sourceTeam.name} → ${targetTeam.name}`,
      contacts.map((contact) => ({ id: contact.id, label: `${contact.displayName} (${contact.email})` })),
      async (job) => {
        const result = await this.runTransfer(sourceTeam, targetTeam, contacts, Boolean(input.deleteSourceTeam), job);
        return result as unknown as Record<string, unknown>;
      }
    );
  }

  async execute(input: TransferTeamInput): Promise<TransferTeamResult> {
    const { sourceTeam, targetTeam, contacts } = await this.validate(input);
    return this.runTransfer(sourceTeam, targetTeam, contacts, Boolean(input.deleteSourceTeam));
  }

  private async validate(input: TransferTeamInput) {
    if (input.sourceTeamId === input.targetTeamId) {
      throw new AppError("A equipe de destino deve ser diferente da equipe de origem", 400);
    }

    const [sourceTeam, targetTeam] = await Promise.all([
      this.teamRepository.findById(input.sourceTeamId),
      this.teamRepository.findById(input.targetTeamId)
    ]);

    if (!sourceTeam) throw new AppError("Equipe de origem nao encontrada", 404);
    if (!targetTeam) throw new AppError("Equipe de destino nao encontrada", 404);

    if (input.deleteSourceTeam && isLocalOnlyTeam(sourceTeam.name)) {
      throw new AppError("A equipe SEM-EQUIPE nao pode ser excluida automaticamente", 409);
    }

    const contacts = await this.contactRepository.findByTeamId(sourceTeam.id);
    if (contacts.length === 0) {
      throw new AppError("A equipe de origem nao possui contatos para transferir", 400);
    }

    return { sourceTeam, targetTeam, contacts };
  }

  private async runTransfer(
    sourceTeam: NonNullable<Awaited<ReturnType<TeamRepository["findById"]>>>,
    targetTeam: NonNullable<Awaited<ReturnType<TeamRepository["findById"]>>>,
    contacts: Awaited<ReturnType<ContactRepository["findByTeamId"]>>,
    deleteSourceTeam: boolean,
    job?: SyncJobSnapshot
  ): Promise<TransferTeamResult> {
    const delayMs = getSyncDelayMs();
    const errors: TransferTeamResult["errors"] = [];
    let transferred = 0;

    for (const [index, contact] of contacts.entries()) {
      const jobItem = job?.items[index];
      if (job && jobItem) {
        job.currentItem = jobItem.label;
        jobItem.status = "processing";
      }

      let removedFromSource = false;
      try {
        if (!isLocalOnlyTeam(sourceTeam.name)) {
          await this.provider.removeContactFromGroup(contact, sourceTeam.name);
          removedFromSource = true;
        }

        if (!isLocalOnlyTeam(targetTeam.name)) {
          await this.provider.addContactToGroup(contact, targetTeam.name);
          if (!targetTeam.googleGroupName) {
            targetTeam.update({ googleGroupName: targetTeam.name });
            await this.teamRepository.update(targetTeam);
          }
        }

        contact.update({
          teamId: targetTeam.id,
          lastSyncedAt: new Date().toISOString()
        });
        await this.contactRepository.update(contact);
        transferred += 1;

        if (job && jobItem) {
          jobItem.status = "success";
          jobItem.message = `Transferido para ${targetTeam.name}`;
          job.succeeded += 1;
        }

        await this.syncLogRepository
          .save(
            new SyncLog({
              action: "transferContact",
              status: "success",
              message: `Contato ${contact.displayName} transferido da equipe ${sourceTeam.name} para ${targetTeam.name}`,
              metadata: {
                contactId: contact.id,
                email: contact.email,
                sourceTeamId: sourceTeam.id,
                sourceTeamName: sourceTeam.name,
                targetTeamId: targetTeam.id,
                targetTeamName: targetTeam.name
              }
            })
          )
          .catch(() => undefined);
      } catch (error) {
        // Compensacao: se ja removeu da equipe antiga e falhou ao adicionar na nova, restaura na antiga.
        if (removedFromSource && !isLocalOnlyTeam(sourceTeam.name)) {
          try {
            await this.provider.addContactToGroup(contact, sourceTeam.name);
          } catch {
            // Preserva erro original.
          }
        }

        const message = error instanceof Error ? error.message : "Erro ao transferir contato";
        errors.push({ contactId: contact.id, email: contact.email, message });

        if (job && jobItem) {
          jobItem.status = "error";
          jobItem.message = message;
          job.failed += 1;
        }

        await this.syncLogRepository
          .save(
            new SyncLog({
              action: "transferContact",
              status: "error",
              message: `Falha ao transferir ${contact.displayName} de ${sourceTeam.name} para ${targetTeam.name}: ${message}`,
              metadata: {
                contactId: contact.id,
                email: contact.email,
                sourceTeamId: sourceTeam.id,
                targetTeamId: targetTeam.id
              }
            })
          )
          .catch(() => undefined);
      } finally {
        if (job) {
          job.processed += 1;
        }
      }

      if (delayMs > 0 && index < contacts.length - 1) {
        await sleep(delayMs);
      }
    }

    let sourceTeamDeleted = false;
    if (deleteSourceTeam && errors.length === 0 && !isLocalOnlyTeam(sourceTeam.name)) {
      if (job) job.currentItem = `Excluindo equipe ${sourceTeam.name}...`;
      const deleteService = new DeleteTeamService(this.teamRepository, this.contactRepository, this.provider);
      await deleteService.execute(sourceTeam.id, { confirmWithMembers: true });
      sourceTeamDeleted = true;
    }

    return {
      sourceTeamId: sourceTeam.id,
      sourceTeamName: sourceTeam.name,
      targetTeamId: targetTeam.id,
      targetTeamName: targetTeam.name,
      total: contacts.length,
      transferred,
      failed: errors.length,
      sourceTeamDeleted,
      errors
    };
  }
}
