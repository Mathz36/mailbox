import { Router } from "express";
import multer from "multer";
import { SettingsController } from "../controllers/SettingsController.js";

export const settingsRoutes = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }
});
const controller = new SettingsController();

settingsRoutes.get("/workspace", (request, response, next) => controller.getWorkspace(request, response).catch(next));
settingsRoutes.put("/workspace", (request, response, next) => controller.saveWorkspace(request, response).catch(next));
settingsRoutes.delete("/workspace", (request, response, next) => controller.clearWorkspace(request, response).catch(next));
settingsRoutes.post("/workspace/test", (request, response, next) => controller.testWorkspace(request, response).catch(next));

settingsRoutes.get("/backups", (request, response, next) => controller.listBackups(request, response).catch(next));
settingsRoutes.post("/backups", (request, response, next) => controller.createBackup(request, response).catch(next));
settingsRoutes.post("/backups/download", (request, response, next) =>
  controller.downloadLiveBackup(request, response).catch(next)
);
settingsRoutes.post("/backups/restore-upload", upload.single("file"), (request, response, next) =>
  controller.restoreUploadedBackup(request, response).catch(next)
);
settingsRoutes.post("/backups/:filename/download", (request, response, next) =>
  controller.downloadStoredBackup(request, response).catch(next)
);
settingsRoutes.post("/backups/:filename/restore", (request, response, next) =>
  controller.restoreStoredBackup(request, response).catch(next)
);
settingsRoutes.delete("/backups/:filename", (request, response, next) =>
  controller.deleteBackup(request, response).catch(next)
);
