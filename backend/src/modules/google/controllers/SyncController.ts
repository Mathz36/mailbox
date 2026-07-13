import type { Request, Response } from "express";
import { SyncAllContactsService } from "../services/SyncAllContactsService.js";
import { SyncContactService } from "../services/SyncContactService.js";
import { SyncTeamLabelsService } from "../services/SyncTeamLabelsService.js";
import { ClearSyncLogsService } from "../../sync/services/ClearSyncLogsService.js";
import { ListSyncLogsService } from "../../sync/services/ListSyncLogsService.js";
import { listSyncLogsSchema } from "../../sync/schemas/syncLogSchemas.js";
import { ImportDirectoryContactsService } from "../services/ImportDirectoryContactsService.js";

export class SyncController {
  async directory(_request: Request, response: Response): Promise<Response> {
    const result = await new ImportDirectoryContactsService().execute();
    return response.json(result);
  }

  async contact(request: Request, response: Response): Promise<Response> {
    const contact = await new SyncContactService().execute(request.params.id);
    return response.json(contact);
  }

  async contacts(_request: Request, response: Response): Promise<Response> {
    const result = await new SyncAllContactsService().execute();
    return response.json(result);
  }

  async teams(_request: Request, response: Response): Promise<Response> {
    const result = await new SyncTeamLabelsService().execute();
    return response.json(result);
  }

  async all(_request: Request, response: Response): Promise<Response> {
    const labels = await new SyncTeamLabelsService().execute();
    const contacts = await new SyncAllContactsService().execute();
    return response.json({ labels, contacts });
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
