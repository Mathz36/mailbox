import { Router } from "express";
import { ContactController } from "../controllers/ContactController.js";

export const contactRoutes = Router();
const controller = new ContactController();

contactRoutes.get("/", (request, response, next) => controller.index(request, response).catch(next));
contactRoutes.get("/export/csv", (request, response, next) => controller.exportCsv(request, response).catch(next));
contactRoutes.get("/:id", (request, response, next) => controller.show(request, response).catch(next));
contactRoutes.post("/", (request, response, next) => controller.create(request, response).catch(next));
contactRoutes.put("/:id", (request, response, next) => controller.update(request, response).catch(next));
contactRoutes.delete("/:id", (request, response, next) => controller.delete(request, response).catch(next));
