import type { DatabaseSync } from "node:sqlite";
import { getSqliteDatabase, pruneExpiredLogs } from "../../../database/SqliteDatabase.js";
import { SyncLog } from "../entities/SyncLog.js";

type SyncLogRow = {
  id: string;
  action: string;
  status: string;
  message: string;
  metadata_json: string | null;
  created_at: string;
};

function toEntity(row: SyncLogRow): SyncLog {
  let metadata: Record<string, unknown> | undefined;
  if (row.metadata_json) {
    try {
      metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
    } catch {
      metadata = undefined;
    }
  }

  return new SyncLog({
    id: row.id,
    action: row.action,
    status: row.status === "error" ? "error" : "success",
    message: row.message,
    metadata,
    createdAt: row.created_at
  });
}

export class SyncLogRepository {
  private readonly dbPath?: string;

  constructor(dbPath?: string) {
    this.dbPath = dbPath;
  }

  private db(): DatabaseSync {
    return getSqliteDatabase(this.dbPath);
  }

  async findAll(): Promise<SyncLog[]> {
    const db = this.db();
    pruneExpiredLogs(db);
    const rows = db.prepare("SELECT * FROM sync_logs ORDER BY created_at DESC").all() as SyncLogRow[];
    return rows.map(toEntity);
  }

  async save(log: SyncLog): Promise<SyncLog> {
    const db = this.db();
    pruneExpiredLogs(db);
    db.prepare(`
      INSERT INTO sync_logs (id, action, status, message, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      log.id,
      log.action,
      log.status,
      log.message,
      log.metadata ? JSON.stringify(log.metadata) : null,
      log.createdAt
    );
    return log;
  }

  async clear(): Promise<void> {
    this.db().exec("DELETE FROM sync_logs");
  }
}
