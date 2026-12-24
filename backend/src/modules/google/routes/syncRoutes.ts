import { Router } from "express";
import { SyncController } from "../controllers/SyncController.js";

export const syncRoutes = Router();
const controller = new SyncController();

syncRoutes.post("/directory/preview", (request, response, next) =>
  controller.directoryPreview(request, response).catch(next)
);
syncRoutes.post("/directory", (request, response, next) => controller.directory(request, response).catch(next));
syncRoutes.post("/contact/:id", (request, response, next) => controller.contact(request, response).catch(next));
syncRoutes.post("/contacts", (request, response, next) => controller.contacts(request, response).catch(next));
syncRoutes.post("/teams", (request, response, next) => controller.teams(request, response).catch(next));
syncRoutes.post("/all", (request, response, next) => controller.all(request, response).catch(next));
syncRoutes.get("/jobs", (request, response, next) => controller.jobs(request, response).catch(next));
syncRoutes.get("/jobs/:jobId", (request, response, next) => controller.jobStatus(request, response).catch(next));
syncRoutes.get("/logs", (request, response, next) => controller.logs(request, response).catch(next));
syncRoutes.delete("/logs", (request, response, next) => controller.clearLogs(request, response).catch(next));
