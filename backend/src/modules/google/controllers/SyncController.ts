import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../../shared/errors/AppError.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { ClearSyncLogsService } from "../../sync/services/ClearSyncLogsService.js";
import { ListSyncLogsService } from "../../sync/services/ListSyncLogsService.js";
import { listSyncLogsSchema } from "../../sync/schemas/syncLogSchemas.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { ImportDirectoryContactsService } from "../services/ImportDirectoryContactsService.js";
import { SyncAllContactsService } from "../services/SyncAllContactsService.js";
import { SyncContactService } from "../services/SyncContactService.js";
import { SyncTeamGroupsService } from "../services/SyncTeamGroupsService.js";
import { createSyncJob, getSyncJob, listSyncJobs } from "../services/WorkspaceSyncQueue.js";

const importDirectoryBodySchema = z
  .object({
    mode: z.enum(["merge", "replace"]).optional(),
    addEmails: z.array(z.string().email()).optional(),
    updateEmails: z.array(z.string().email()).optional(),
    removeEmails: z.array(z.string().email()).optional()
  })
  .optional();

export class SyncController {
  async directoryPreview(_request: Request, response: Response): Promise<Response> {
    const preview = await new ImportDirectoryContactsService().preview();
    return response.json(preview);
  }

  async directory(request: Request, response: Response): Promise<Response> {
    const options = importDirectoryBodySchema.parse(request.body) ?? {};
    const result = await new ImportDirectoryContactsService().execute(options);
    return response.json(result);
  }

  async contact(request: Request, response: Response): Promise<Response> {
    const contact = await new SyncContactService().execute(request.params.id);
    return response.json(contact);
  }

  async contacts(request: Request, response: Response): Promise<Response> {
    const service = new SyncAllContactsService();
    if (request.query.async === "true") {
      const job = await service.startJob();
      return response.status(202).json(job);
    }
    const result = await service.execute();
    return response.json(result);
  }

  async teams(request: Request, response: Response): Promise<Response> {
    const service = new SyncTeamGroupsService();
    if (request.query.async === "true") {
      const job = await service.startJob();
      return response.status(202).json(job);
    }
    const result = await service.execute();
    return response.json(result);
  }

  async all(request: Request, response: Response): Promise<Response> {
    if (request.query.async === "true") {
      const [teams, contacts] = await Promise.all([
        new TeamRepository().findAll(),
        new ContactRepository().findAll()
      ]);
      const workspaceTeams = teams.filter((team) => !isLocalOnlyTeam(team.name));
      const items = [
        ...workspaceTeams.map((team) => ({ id: `team:${team.id}`, label: `Equipe: ${team.name}` })),
        ...contacts.map((contact) => ({ id: contact.id, label: `${contact.displayName} (${contact.email})` }))
      ];

      const job = createSyncJob("sync_all", "Sincronização completa (grupos e contatos)", items, async (activeJob) => {
        const groups = await new SyncTeamGroupsService().execute(activeJob);
        const contactsResult = await new SyncAllContactsService().execute(activeJob);
        return { groups, contacts: contactsResult };
      });
      return response.status(202).json(job);
    }

    const groups = await new SyncTeamGroupsService().execute();
    const contacts = await new SyncAllContactsService().execute();
    return response.json({ groups, contacts });
  }

  async jobs(_request: Request, response: Response): Promise<Response> {
    return response.json(listSyncJobs());
  }

  async jobStatus(request: Request, response: Response): Promise<Response> {
    const job = getSyncJob(request.params.jobId);
    if (!job) throw new AppError("Job de sincronizacao nao encontrado", 404);
    return response.json(job);
  }

  async logs(request: Request, response: Response): Promise<Response> {
    const filters = listSyncLogsSchema.parse(request.query);
    const result = await new ListSyncLogsService().execute(filters);
    return response.json(result);
  }

  async clearLogs(_request: Request, response: Response): Promise<Response> {
    await new ClearSyncLogsService().execute();
    return response.status(204).send();
  }
}
