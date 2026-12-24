import type { DatabaseSync } from "node:sqlite";
import { getSqliteDatabase, pruneExpiredLogs } from "../../../database/SqliteDatabase.js";
import { ImportLog, type ImportError, type ImportMode } from "../entities/ImportLog.js";

type ImportLogRow = {
  id: string;
  mode: string;
  total_rows: number;
  imported: number;
  added: number;
  updated: number;
  removed: number;
  errors_json: string;
  created_at: string;
};

function toEntity(row: ImportLogRow): ImportLog {
  let errors: ImportError[] = [];
  try {
    errors = JSON.parse(row.errors_json) as ImportError[];
  } catch {
    errors = [];
  }

  return new ImportLog({
    id: row.id,
    mode: row.mode === "merge" ? "merge" : ("replace" as ImportMode),
    totalRows: row.total_rows,
    imported: row.imported,
    added: row.added,
    updated: row.updated,
    removed: row.removed,
    errors,
    createdAt: row.created_at
  });
}

export class ImportLogRepository {
  private readonly dbPath?: string;

  constructor(dbPath?: string) {
    this.dbPath = dbPath;
  }

  private db(): DatabaseSync {
    return getSqliteDatabase(this.dbPath);
  }

  async findAll(): Promise<ImportLog[]> {
    const db = this.db();
    pruneExpiredLogs(db);
    const rows = db.prepare("SELECT * FROM import_logs ORDER BY created_at DESC").all() as ImportLogRow[];
    return rows.map(toEntity);
  }

  async save(log: ImportLog): Promise<ImportLog> {
    const db = this.db();
    pruneExpiredLogs(db);
    db.prepare(`
      INSERT INTO import_logs
        (id, mode, total_rows, imported, added, updated, removed, errors_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      log.id,
      log.mode,
      log.totalRows,
      log.imported,
      log.added,
      log.updated,
      log.removed,
      JSON.stringify(log.errors),
      log.createdAt
    );
    return log;
  }
}
