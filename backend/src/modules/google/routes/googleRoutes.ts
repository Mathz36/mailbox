import { Router } from "express";
import { GoogleWorkspaceController } from "../controllers/GoogleWorkspaceController.js";

export const googleRoutes = Router();
const controller = new GoogleWorkspaceController();

googleRoutes.get("/workspace/status", (request, response, next) => controller.status(request, response).catch(next));
