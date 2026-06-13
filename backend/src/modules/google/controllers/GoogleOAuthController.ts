import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";
import { GoogleTokenRepository } from "../repositories/GoogleTokenRepository.js";
import { GoogleOAuthService } from "../services/GoogleOAuthService.js";

export class GoogleOAuthController {
  async url(_request: Request, response: Response): Promise<Response> {
    if (process.env.GOOGLE_CONTACTS_PROVIDER === "workspace") {
      return response.json({
        url: null,
        message: "Modo Google Workspace usa conta de serviço e não precisa de OAuth pelo navegador."
      });
    }

    const url = new GoogleOAuthService().getAuthUrl();
    return response.json({ url });
  }

  async callback(request: Request, response: Response): Promise<Response> {
    const code = typeof request.query.code === "string" ? request.query.code : undefined;
    if (!code) {
      throw new AppError("Código OAuth do Google é obrigatório", 400);
    }

    await new GoogleOAuthService().handleCallback(code);
    return response.send("Google conectado com sucesso. Você pode fechar esta aba e voltar ao sistema.");
  }

  async status(_request: Request, response: Response): Promise<Response> {
    if (process.env.GOOGLE_CONTACTS_PROVIDER === "workspace") {
      const connected = Boolean(
        process.env.GOOGLE_WORKSPACE_DOMAIN &&
          process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL &&
          process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL &&
          (process.env.GOOGLE_WORKSPACE_PRIVATE_KEY || process.env.GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64)
      );

      return response.json({
        provider: "workspace",
        connected,
        domain: process.env.GOOGLE_WORKSPACE_DOMAIN ?? "dominio.com.br",
        message: connected
          ? "Google Workspace configurado para contatos compartilhados do domínio."
          : "Configuração do Google Workspace incompleta no .env."
      });
    }

    const status = await new GoogleOAuthService().status();
    return response.json({ provider: "oauth", ...status });
  }

  async disconnect(_request: Request, response: Response): Promise<Response> {
    await new GoogleTokenRepository().clear();
    return response.status(204).send();
  }
}
