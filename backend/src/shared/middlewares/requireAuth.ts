import type { RequestHandler } from "express";
import { AuthService } from "../../modules/auth/services/AuthService.js";

export const requireAuth: RequestHandler = (request, _response, next) => {
  try {
    new AuthService().currentUser(request);
    next();
  } catch (error) {
    next(error);
  }
};
