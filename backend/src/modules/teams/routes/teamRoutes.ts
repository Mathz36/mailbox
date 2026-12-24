import { Router } from "express";
import { TeamController } from "../controllers/TeamController.js";

export const teamRoutes = Router();
const controller = new TeamController();

teamRoutes.get("/", (request, response, next) => controller.index(request, response).catch(next));
teamRoutes.get("/:id/deletion-check", (request, response, next) =>
  controller.deletionCheck(request, response).catch(next)
);
teamRoutes.get("/:id", (request, response, next) => controller.show(request, response).catch(next));
teamRoutes.post("/", (request, response, next) => controller.create(request, response).catch(next));
teamRoutes.post("/:id/transfer", (request, response, next) => controller.transfer(request, response).catch(next));
teamRoutes.delete("/:id", (request, response, next) => controller.delete(request, response).catch(next));
