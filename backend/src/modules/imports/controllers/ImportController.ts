import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";
import { ImportContactsCsvService } from "../../contacts/services/ImportContactsCsvService.js";
import { ImportLogRepository } from "../repositories/ImportLogRepository.js";

export class ImportController {
  async importContactsCsv(request: Request, response: Response): Promise<Response> {
    const content = request.file?.buffer.toString("utf8") ?? request.body?.csv;

    if (!content) {
      throw new AppError("Envie um arquivo CSV ou o campo csv no corpo da requisicao", 400);
    }

    const log = await new ImportContactsCsvService().execute(content);
    return response.status(201).json(log);
  }

  async logs(_request: Request, response: Response): Promise<Response> {
    const logs = await new ImportLogRepository().findAll();
    return response.json(logs);
  }
}
