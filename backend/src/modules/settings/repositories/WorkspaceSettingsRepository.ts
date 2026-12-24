import type { DatabaseSync } from "node:sqlite";
import { getSqliteDatabase } from "../../../database/SqliteDatabase.js";
import { decryptSecret, encryptSecret } from "../../../shared/utils/crypto.js";

export type WorkspaceConfigSource = "database" | "env" | "none";

export type ResolvedWorkspaceConfig = {
  source: WorkspaceConfigSource;
  configured: boolean;
  decryptionFailed: boolean;
  domain?: string;
  adminEmail?: string;
  serviceAccountEmail?: string;
  privateKey?: string;
  syncDelayMs: number;
  updatedAt?: string;
};

export type PublicWorkspaceSettings = Omit<ResolvedWorkspaceConfig, "privateKey"> & {
  hasPrivateKey: boolean;
};

type SettingsRow = {
  id: number;
  domain: string;
  admin_email: string;
  service_account_email: string;
  private_key_encrypted: string;
  sync_delay_ms: number;
  updated_at: string;
};

function readEnvPrivateKey(): string | undefined {
  const base64Key = process.env.GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64?.trim();
  if (base64Key) {
    return Buffer.from(base64Key, "base64").toString("utf8");
  }
  const raw = process.env.GOOGLE_WORKSPACE_PRIVATE_KEY?.trim();
  return raw ? raw.replace(/\\n/g, "\n") : undefined;
}

function readEnvSyncDelayMs(): number {
  const raw = process.env.WORKSPACE_SYNC_DELAY_MS;
  if (raw !== undefined && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  if (process.env.NODE_ENV === "test") return 0;
  return 1000;
}

export class WorkspaceSettingsRepository {
  private readonly dbPath?: string;

  constructor(dbPath?: string) {
    this.dbPath = dbPath;
  }

  private db(): DatabaseSync {
    return getSqliteDatabase(this.dbPath);
  }

  getResolvedConfig(): ResolvedWorkspaceConfig {
    const row = this.db()
      .prepare("SELECT * FROM workspace_settings WHERE id = 1")
      .get() as SettingsRow | undefined;

    if (row) {
      const decrypted = decryptSecret(row.private_key_encrypted);
      if (!decrypted.ok) {
        return {
          source: "database",
          configured: false,
          decryptionFailed: true,
          domain: row.domain,
          adminEmail: row.admin_email,
          serviceAccountEmail: row.service_account_email,
          privateKey: undefined,
          syncDelayMs: row.sync_delay_ms,
          updatedAt: row.updated_at
        };
      }

      const configured = Boolean(
        row.domain && row.admin_email && row.service_account_email && decrypted.value
      );

      return {
        source: "database",
        configured,
        decryptionFailed: false,
        domain: row.domain,
        adminEmail: row.admin_email,
        serviceAccountEmail: row.service_account_email,
        privateKey: decrypted.value,
        syncDelayMs: row.sync_delay_ms,
        updatedAt: row.updated_at
      };
    }

    const domain = process.env.GOOGLE_WORKSPACE_DOMAIN?.trim() || undefined;
    const adminEmail = process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL?.trim() || undefined;
    const serviceAccountEmail = process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL?.trim() || undefined;
    const privateKey = readEnvPrivateKey();
    const hasAnyEnv = Boolean(domain || adminEmail || serviceAccountEmail || privateKey);
    const configured = Boolean(domain && adminEmail && serviceAccountEmail && privateKey);

    return {
      source: hasAnyEnv ? "env" : "none",
      configured,
      decryptionFailed: false,
      domain,
      adminEmail,
      serviceAccountEmail,
      privateKey,
      syncDelayMs: readEnvSyncDelayMs()
    };
  }

  getPublicSettings(): PublicWorkspaceSettings {
    const { privateKey, ...publicData } = this.getResolvedConfig();
    return {
      ...publicData,
      hasPrivateKey: Boolean(privateKey)
    };
  }

  save(input: {
    domain: string;
    adminEmail: string;
    serviceAccountEmail: string;
    privateKey: string;
    syncDelayMs: number;
  }): PublicWorkspaceSettings {
    const now = new Date().toISOString();
    const encryptedKey = encryptSecret(input.privateKey);

    this.db()
      .prepare(`
        INSERT INTO workspace_settings
          (id, domain, admin_email, service_account_email, private_key_encrypted, sync_delay_ms, updated_at)
        VALUES (1, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          domain = excluded.domain,
          admin_email = excluded.admin_email,
          service_account_email = excluded.service_account_email,
          private_key_encrypted = excluded.private_key_encrypted,
          sync_delay_ms = excluded.sync_delay_ms,
          updated_at = excluded.updated_at
      `)
      .run(
        input.domain.trim().toLowerCase(),
        input.adminEmail.trim().toLowerCase(),
        input.serviceAccountEmail.trim().toLowerCase(),
        encryptedKey,
        input.syncDelayMs,
        now
      );

    return this.getPublicSettings();
  }

  clear(): void {
    this.db().prepare("DELETE FROM workspace_settings WHERE id = 1").run();
  }
}
