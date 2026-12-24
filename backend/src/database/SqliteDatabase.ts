import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDatabaseFilePath } from "../shared/utils/paths.js";

const connections = new Map<string, DatabaseSync>();

export const LOG_RETENTION_DAYS = 90;

export function getSqliteDatabase(filePath = getDatabaseFilePath("mailbox.db")): DatabaseSync {
  const existing = connections.get(filePath);
  if (existing) {
    return existing;
  }

  mkdirSync(dirname(filePath), { recursive: true });
  const db = new DatabaseSync(filePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      google_group_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      team_id TEXT REFERENCES teams(id) ON DELETE RESTRICT,
      google_resource_name TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_contacts_team_id ON contacts(team_id);
    CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(email);

    CREATE TABLE IF NOT EXISTS import_logs (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'replace',
      total_rows INTEGER NOT NULL,
      imported INTEGER NOT NULL,
      added INTEGER NOT NULL DEFAULT 0,
      updated INTEGER NOT NULL DEFAULT 0,
      removed INTEGER NOT NULL DEFAULT 0,
      errors_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_import_logs_created_at ON import_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS sync_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      message TEXT NOT NULL,
      metadata_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sync_logs_created_at ON sync_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sync_logs_action ON sync_logs(action);
    CREATE INDEX IF NOT EXISTS idx_sync_logs_status ON sync_logs(status);

    CREATE TABLE IF NOT EXISTS workspace_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      domain TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      service_account_email TEXT NOT NULL,
      private_key_encrypted TEXT NOT NULL,
      sync_delay_ms INTEGER NOT NULL DEFAULT 1000,
      updated_at TEXT NOT NULL
    );
  `);

  migrateLegacyJsonIfNeeded(db, dirname(filePath));
  pruneExpiredLogs(db);

  connections.set(filePath, db);
  return db;
}

export function closeSqliteDatabase(filePath?: string): void {
  if (filePath) {
    const db = connections.get(filePath);
    if (db) {
      db.close();
      connections.delete(filePath);
    }
    return;
  }

  for (const [key, db] of connections.entries()) {
    db.close();
    connections.delete(key);
  }
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if transaction already aborted.
    }
    throw error;
  }
}

export function pruneExpiredLogs(db: DatabaseSync, retentionDays = LOG_RETENTION_DAYS): void {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("DELETE FROM sync_logs WHERE created_at < ?").run(cutoff);
  db.prepare("DELETE FROM import_logs WHERE created_at < ?").run(cutoff);
}

function readLegacyJson<T>(filePath: string): T[] {
  if (!existsSync(filePath)) return [];
  try {
    const content = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function migrateLegacyJsonIfNeeded(db: DatabaseSync, dataDir: string): void {
  const teamCount = Number(db.prepare("SELECT COUNT(*) AS count FROM teams").get()?.count ?? 0);
  const contactCount = Number(db.prepare("SELECT COUNT(*) AS count FROM contacts").get()?.count ?? 0);
  const syncCount = Number(db.prepare("SELECT COUNT(*) AS count FROM sync_logs").get()?.count ?? 0);
  const importCount = Number(db.prepare("SELECT COUNT(*) AS count FROM import_logs").get()?.count ?? 0);

  if (teamCount > 0 || contactCount > 0 || syncCount > 0 || importCount > 0) {
    return;
  }

  const legacyTeams = readLegacyJson<{
    id?: string;
    name?: string;
    slug?: string;
    googleGroupName?: string;
    createdAt?: string;
    updatedAt?: string;
  }>(join(dataDir, "teams.json"));

  const legacyContacts = readLegacyJson<{
    id?: string;
    code?: string;
    name?: string;
    displayName?: string;
    email?: string;
    teamId?: string;
    googleResourceName?: string;
    lastSyncedAt?: string;
    createdAt?: string;
    updatedAt?: string;
  }>(join(dataDir, "contacts.json"));

  const legacyImportLogs = readLegacyJson<{
    id?: string;
    totalRows?: number;
    imported?: number;
    errors?: unknown[];
    createdAt?: string;
  }>(join(dataDir, "import-logs.json"));

  const legacySyncLogs = readLegacyJson<{
    id?: string;
    action?: string;
    status?: string;
    message?: string;
    metadata?: Record<string, unknown>;
    createdAt?: string;
  }>(join(dataDir, "sync-logs.json"));

  if (
    legacyTeams.length === 0 &&
    legacyContacts.length === 0 &&
    legacyImportLogs.length === 0 &&
    legacySyncLogs.length === 0
  ) {
    return;
  }

  const now = new Date().toISOString();
  const validTeamIds = new Set<string>();

  runInTransaction(db, () => {
    const insertTeam = db.prepare(`
      INSERT OR IGNORE INTO teams (id, name, slug, google_group_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const team of legacyTeams) {
      if (!team.id || !team.name || !team.slug) continue;
      insertTeam.run(
        team.id,
        team.name,
        team.slug,
        team.googleGroupName ?? null,
        team.createdAt ?? now,
        team.updatedAt ?? now
      );
      validTeamIds.add(team.id);
    }

    const insertContact = db.prepare(`
      INSERT OR IGNORE INTO contacts
        (id, code, name, display_name, email, team_id, google_resource_name, last_synced_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const contact of legacyContacts) {
      if (!contact.id || !contact.code || !contact.name || !contact.email) continue;
      const safeTeamId = contact.teamId && validTeamIds.has(contact.teamId) ? contact.teamId : null;
      insertContact.run(
        contact.id,
        contact.code.trim(),
        contact.name.trim(),
        contact.displayName?.trim() || `${contact.code.trim()} - ${contact.name.trim()}`,
        contact.email.trim().toLowerCase(),
        safeTeamId,
        contact.googleResourceName ?? null,
        contact.lastSyncedAt ?? null,
        contact.createdAt ?? now,
        contact.updatedAt ?? now
      );
    }

    const insertImportLog = db.prepare(`
      INSERT OR IGNORE INTO import_logs
        (id, mode, total_rows, imported, added, updated, removed, errors_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const log of legacyImportLogs) {
      if (!log.id) continue;
      insertImportLog.run(
        log.id,
        "replace",
        log.totalRows ?? 0,
        log.imported ?? 0,
        log.imported ?? 0,
        0,
        0,
        JSON.stringify(log.errors ?? []),
        log.createdAt ?? now
      );
    }

    const insertSyncLog = db.prepare(`
      INSERT OR IGNORE INTO sync_logs (id, action, status, message, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const log of legacySyncLogs) {
      if (!log.id || !log.action || !log.status || !log.message) continue;
      insertSyncLog.run(
        log.id,
        log.action,
        log.status,
        log.message,
        log.metadata ? JSON.stringify(log.metadata) : null,
        log.createdAt ?? now
      );
    }
  });
}
