import type { Request, Response } from "express";

export class GoogleWorkspaceController {
  async status(_request: Request, response: Response): Promise<Response> {
    const connected = Boolean(
      process.env.GOOGLE_WORKSPACE_DOMAIN &&
        process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL &&
        process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL &&
        (process.env.GOOGLE_WORKSPACE_PRIVATE_KEY || process.env.GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64)
    );

    return response.json({
      provider: "workspace",
      connected,
      domain: process.env.GOOGLE_WORKSPACE_DOMAIN ?? null,
      message: connected
        ? "Google Workspace configurado para contatos compartilhados do dominio."
        : "Configuracao do Google Workspace incompleta no .env."
    });
  }
}
