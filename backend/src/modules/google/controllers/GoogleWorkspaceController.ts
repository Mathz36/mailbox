import type { Request, Response } from "express";
import { WorkspaceSettingsRepository } from "../../settings/repositories/WorkspaceSettingsRepository.js";

export class GoogleWorkspaceController {
  async status(_request: Request, response: Response): Promise<Response> {
    const config = new WorkspaceSettingsRepository().getPublicSettings();

    const message = config.decryptionFailed
      ? "Chave privada salva nao pode ser descriptografada (AUTH_SESSION_SECRET alterado). Reenvie o arquivo .json em Configuracoes."
      : config.configured
        ? `Google Workspace configurado (${config.source === "database" ? "tela de Configuracoes" : ".env"}) para contatos compartilhados do dominio.`
        : "Configuracao do Google Workspace incompleta. Configure em Configuracoes ou no arquivo .env.";

    return response.json({
      provider: "workspace",
      connected: config.configured,
      source: config.source,
      decryptionFailed: config.decryptionFailed,
      domain: config.domain ?? null,
      message
    });
  }
}
