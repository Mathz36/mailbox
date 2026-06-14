import { Router } from "express";
import { AuthController } from "../controllers/AuthController.js";

export const authRoutes = Router();
const controller = new AuthController();

authRoutes.post("/login", (request, response, next) => controller.login(request, response).catch(next));
authRoutes.get("/me", (request, response, next) => controller.me(request, response).catch(next));
authRoutes.post("/logout", (request, response, next) => controller.logout(request, response).catch(next));
