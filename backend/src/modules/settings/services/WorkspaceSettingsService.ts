import { google } from "googleapis";
import { z } from "zod";
import { AppError } from "../../../shared/errors/AppError.js";
import { AuthService } from "../../auth/services/AuthService.js";
import {
  WorkspaceSettingsRepository,
  type PublicWorkspaceSettings
} from "../repositories/WorkspaceSettingsRepository.js";

const domainSharedContactsScope = "https://www.google.com/m8/feeds";
const directoryGroupScopes = [
  "https://www.googleapis.com/auth/admin.directory.group",
  "https://www.googleapis.com/auth/admin.directory.group.member"
];

export const saveWorkspaceSettingsSchema = z.object({
  adminPassword: z.string().min(1, "Senha administrativa e obrigatoria"),
  domain: z
    .string()
    .trim()
    .min(3, "Dominio e obrigatorio")
    .regex(/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, "Dominio invalido (ex: dominio.com.br)"),
  adminEmail: z.string().trim().email("E-mail do administrador invalido"),
  serviceAccountEmail: z.string().trim().email("E-mail da Service Account invalido"),
  privateKey: z.string().optional(),
  syncDelayMs: z.coerce.number().int().min(0).max(10000).default(1000)
});

export const adminPasswordSchema = z.object({
  adminPassword: z.string().min(1, "Senha administrativa e obrigatoria")
});

export type SaveWorkspaceSettingsInput = z.infer<typeof saveWorkspaceSettingsSchema>;

export type WorkspaceConnectionTestResult = {
  ok: boolean;
  domain: string;
  source: string;
  sharedContacts: { ok: boolean; message: string };
  directoryGroups: { ok: boolean; message: string };
};

function normalizePrivateKey(raw: string): string {
  return raw.trim().replace(/\r\n/g, "\n").replace(/\\n/g, "\n");
}

function validatePrivateKey(key: string): void {
  if (!key.includes("-----BEGIN") || !key.includes("PRIVATE KEY-----")) {
    throw new AppError(
      "Chave privada invalida. Use o arquivo .json da Service Account do Google Cloud ou uma chave PEM valida.",
      400
    );
  }
}

export class WorkspaceSettingsService {
  constructor(
    private readonly repository = new WorkspaceSettingsRepository(),
    private readonly authService = new AuthService()
  ) {}

  getSettings(): PublicWorkspaceSettings {
    return this.repository.getPublicSettings();
  }

  saveSettings(input: SaveWorkspaceSettingsInput): PublicWorkspaceSettings {
    this.authService.verifyAdminPassword(input.adminPassword);

    const current = this.repository.getResolvedConfig();
    const providedKey = input.privateKey?.trim();
    const finalPrivateKey = providedKey ? normalizePrivateKey(providedKey) : current.privateKey;

    if (!finalPrivateKey) {
      throw new AppError("Chave privada da Service Account e obrigatoria", 400);
    }

    validatePrivateKey(finalPrivateKey);

    return this.repository.save({
      domain: input.domain,
      adminEmail: input.adminEmail,
      serviceAccountEmail: input.serviceAccountEmail,
      privateKey: finalPrivateKey,
      syncDelayMs: input.syncDelayMs
    });
  }

  clearSettings(adminPassword: string): PublicWorkspaceSettings {
    this.authService.verifyAdminPassword(adminPassword);
    this.repository.clear();
    return this.repository.getPublicSettings();
  }

  async testConnection(): Promise<WorkspaceConnectionTestResult> {
    const config = this.repository.getResolvedConfig();

    if (config.decryptionFailed) {
      throw new AppError(
        "Nao foi possivel descriptografar a chave privada salva (AUTH_SESSION_SECRET alterado). Reenvie o arquivo .json da Service Account.",
        409
      );
    }

    if (!config.configured || !config.domain || !config.adminEmail || !config.serviceAccountEmail || !config.privateKey) {
      throw new AppError("Configuracao do Google Workspace incompleta. Preencha e salve antes de testar.", 400);
    }

    const sharedContacts = await this.testSharedContactsApi(
      config.domain,
      config.adminEmail,
      config.serviceAccountEmail,
      config.privateKey
    );

    const directoryGroups = await this.testDirectoryGroupsApi(
      config.domain,
      config.adminEmail,
      config.serviceAccountEmail,
      config.privateKey
    );

    return {
      ok: sharedContacts.ok && directoryGroups.ok,
      domain: config.domain,
      source: config.source,
      sharedContacts,
      directoryGroups
    };
  }

  private async testSharedContactsApi(
    domain: string,
    adminEmail: string,
    serviceAccountEmail: string,
    privateKey: string
  ): Promise<{ ok: boolean; message: string }> {
    try {
      const auth = new google.auth.JWT({
        email: serviceAccountEmail,
        key: privateKey,
        scopes: [domainSharedContactsScope],
        subject: adminEmail
      });
      const token = await auth.getAccessToken();
      if (!token.token) {
        return { ok: false, message: "Nao foi possivel obter token OAuth para Domain Shared Contacts." };
      }

      const url = `https://www.google.com/m8/feeds/contacts/${encodeURIComponent(domain)}/full?max-results=1`;
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token.token}`,
          "GData-Version": "3.0"
        }
      });

      if (!response.ok) {
        const text = await response.text().catch(() => response.statusText);
        return {
          ok: false,
          message: `Erro HTTP ${response.status} na Domain Shared Contacts API: ${text.slice(0, 200)}`
        };
      }

      return { ok: true, message: "Domain Shared Contacts API conectada com sucesso." };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : "Erro ao testar Domain Shared Contacts API."
      };
    }
  }

  private async testDirectoryGroupsApi(
    domain: string,
    adminEmail: string,
    serviceAccountEmail: string,
    privateKey: string
  ): Promise<{ ok: boolean; message: string }> {
    try {
      const auth = new google.auth.JWT({
        email: serviceAccountEmail,
        key: privateKey,
        scopes: directoryGroupScopes,
        subject: adminEmail
      });
      const directory = google.admin({ version: "directory_v1", auth: auth as never });
      await directory.groups.list({ domain, maxResults: 1 });
      return { ok: true, message: "Admin Directory API (Grupos) conectada com sucesso." };
    } catch (error) {
      const data = (error as { response?: { data?: { error?: { message?: string } } } }).response?.data;
      const detail = data?.error?.message ?? (error instanceof Error ? error.message : "Erro ao testar Admin Directory API.");
      return { ok: false, message: detail };
    }
  }
}
