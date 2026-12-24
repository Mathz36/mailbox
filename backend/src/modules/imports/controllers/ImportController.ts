import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";
import { ImportContactsCsvService } from "../../contacts/services/ImportContactsCsvService.js";
import type { ImportMode } from "../entities/ImportLog.js";
import { ImportLogRepository } from "../repositories/ImportLogRepository.js";

function extractMode(request: Request): ImportMode {
  const raw = request.body?.mode ?? request.query?.mode;
  if (raw === undefined || raw === "") return "merge";
  if (raw === "merge" || raw === "replace") return raw;
  throw new AppError("Modo de importacao invalido. Use 'merge' ou 'replace'.", 400);
}

function extractCsvContent(request: Request): string {
  const content = request.file?.buffer.toString("utf8") ?? request.body?.csv;
  if (!content) {
    throw new AppError("Envie um arquivo CSV ou o campo csv no corpo da requisicao", 400);
  }
  return content;
}

export class ImportController {
  async previewContactsCsv(request: Request, response: Response): Promise<Response> {
    const content = extractCsvContent(request);
    const mode = extractMode(request);
    const preview = await new ImportContactsCsvService().preview(content, mode);
    return response.json(preview);
  }

  async importContactsCsv(request: Request, response: Response): Promise<Response> {
    const content = extractCsvContent(request);
    const mode = extractMode(request);
    const log = await new ImportContactsCsvService().execute(content, mode);
    return response.status(201).json(log);
  }

  async logs(_request: Request, response: Response): Promise<Response> {
    const logs = await new ImportLogRepository().findAll();
    return response.json(logs);
  }
}
