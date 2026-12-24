import { rmSync } from "node:fs";
import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";
import { DatabaseBackupService } from "../services/DatabaseBackupService.js";
import {
  adminPasswordSchema,
  saveWorkspaceSettingsSchema,
  WorkspaceSettingsService
} from "../services/WorkspaceSettingsService.js";

export class SettingsController {
  async getWorkspace(_request: Request, response: Response): Promise<Response> {
    const settings = new WorkspaceSettingsService().getSettings();
    return response.json(settings);
  }

  async saveWorkspace(request: Request, response: Response): Promise<Response> {
    const input = saveWorkspaceSettingsSchema.parse(request.body);
    const settings = new WorkspaceSettingsService().saveSettings(input);
    return response.json(settings);
  }

  async clearWorkspace(request: Request, response: Response): Promise<Response> {
    const { adminPassword } = adminPasswordSchema.parse(request.body);
    const settings = new WorkspaceSettingsService().clearSettings(adminPassword);
    return response.json(settings);
  }

  async testWorkspace(_request: Request, response: Response): Promise<Response> {
    const result = await new WorkspaceSettingsService().testConnection();
    return response.json(result);
  }

  async listBackups(_request: Request, response: Response): Promise<Response> {
    const backups = new DatabaseBackupService().listBackups();
    return response.json(backups);
  }

  async createBackup(_request: Request, response: Response): Promise<Response> {
    const backup = new DatabaseBackupService().createBackup("manual");
    return response.status(201).json(backup);
  }

  async downloadLiveBackup(request: Request, response: Response): Promise<void> {
    const { adminPassword } = adminPasswordSchema.parse(request.body);
    const { filePath, downloadName } = new DatabaseBackupService().createTemporaryDownloadSnapshot(adminPassword);
    response.download(filePath, downloadName, () => {
      rmSync(filePath, { force: true });
    });
  }

  async downloadStoredBackup(request: Request, response: Response): Promise<void> {
    const { adminPassword } = adminPasswordSchema.parse(request.body);
    const fullPath = new DatabaseBackupService().verifyDownloadAccess(request.params.filename, adminPassword);
    response.download(fullPath, request.params.filename);
  }

  async restoreStoredBackup(request: Request, response: Response): Promise<Response> {
    const { adminPassword } = adminPasswordSchema.parse(request.body);
    const result = new DatabaseBackupService().restoreFromBackupFile(request.params.filename, adminPassword);
    return response.json({
      message: "Backup restaurado com sucesso",
      safetyBackup: result.safetyBackup
    });
  }

  async restoreUploadedBackup(request: Request, response: Response): Promise<Response> {
    const { adminPassword } = adminPasswordSchema.parse(request.body);
    if (!request.file?.buffer) {
      throw new AppError("Envie um arquivo .db valido no campo file", 400);
    }
    const result = new DatabaseBackupService().restoreFromBuffer(request.file.buffer, adminPassword);
    return response.json({
      message: "Backup restaurado com sucesso",
      safetyBackup: result.safetyBackup
    });
  }

  async deleteBackup(request: Request, response: Response): Promise<Response> {
    const { adminPassword } = adminPasswordSchema.parse(request.body);
    new DatabaseBackupService().deleteBackup(request.params.filename, adminPassword);
    return response.status(204).send();
  }
}
