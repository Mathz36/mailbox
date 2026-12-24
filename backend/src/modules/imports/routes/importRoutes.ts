import { Router } from "express";
import multer from "multer";
import { ImportController } from "../controllers/ImportController.js";

export const importRoutes = Router();
const upload = multer({ storage: multer.memoryStorage() });
const controller = new ImportController();

importRoutes.post("/contacts-csv/preview", upload.single("file"), (request, response, next) =>
  controller.previewContactsCsv(request, response).catch(next)
);
importRoutes.post("/contacts-csv", upload.single("file"), (request, response, next) =>
  controller.importContactsCsv(request, response).catch(next)
);
importRoutes.get("/logs", (request, response, next) => controller.logs(request, response).catch(next));
