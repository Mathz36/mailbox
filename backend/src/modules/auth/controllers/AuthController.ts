import type { Request, Response } from "express";
import { AuthService } from "../services/AuthService.js";

export class AuthController {
  constructor(private readonly authService = new AuthService()) {}

  async login(request: Request, response: Response): Promise<Response> {
    const { username, password } = request.body as { username?: string; password?: string };
    const clientKey = request.ip ?? request.socket.remoteAddress ?? "global";
    const user = this.authService.login(username ?? "", password ?? "", response, clientKey);
    return response.json({ user: { username: user.username } });
  }

  async me(request: Request, response: Response): Promise<Response> {
    const user = this.authService.currentUser(request);
    return response.json({ user: { username: user.username } });
  }

  async logout(_request: Request, response: Response): Promise<Response> {
    this.authService.logout(response);
    return response.status(204).send();
  }
}
