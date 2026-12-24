import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { closeSqliteDatabase, getSqliteDatabase } from "../../../database/SqliteDatabase.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { getDatabaseFilePath } from "../../../shared/utils/paths.js";
import { AuthService } from "../../auth/services/AuthService.js";

const SAFE_BACKUP_FILENAME = /^mailbox-[a-z0-9._-]+\.db$/i;
const AUTO_BACKUP_RETENTION = 14;
const REQUIRED_TABLES = ["teams", "contacts", "import_logs", "sync_logs"] as const;

export type BackupFileInfo = {
  filename: string;
  kind: "auto" | "manual" | "pre-restore";
  sizeBytes: number;
  createdAt: string;
};

function formatTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function escapeSqlLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function inferBackupKind(filename: string): BackupFileInfo["kind"] {
  if (filename.startsWith("mailbox-auto-")) return "auto";
  if (filename.startsWith("mailbox-pre-restore-")) return "pre-restore";
  return "manual";
}

export class DatabaseBackupService {
  private readonly dbPath: string;
  private readonly backupsDir: string;

  constructor(
    dbPath = getDatabaseFilePath("mailbox.db"),
    private readonly authService = new AuthService()
  ) {
    this.dbPath = dbPath;
    this.backupsDir = join(dirname(dbPath), "backups");
  }

  ensureBackupsDir(): string {
    mkdirSync(this.backupsDir, { recursive: true });
    return this.backupsDir;
  }

  createBackup(kind: "manual" | "auto" | "pre-restore" = "manual", customFilename?: string): BackupFileInfo {
    this.ensureBackupsDir();
    const db = getSqliteDatabase(this.dbPath);

    const filename = customFilename ?? `mailbox-${kind}-${formatTimestamp()}.db`;
    if (!SAFE_BACKUP_FILENAME.test(filename)) {
      throw new AppError("Nome de arquivo de backup invalido", 400);
    }

    const targetPath = join(this.backupsDir, filename);
    if (existsSync(targetPath)) {
      rmSync(targetPath, { force: true });
    }

    db.exec(`VACUUM INTO '${escapeSqlLiteral(targetPath)}'`);

    if (kind === "auto") {
      this.pruneAutoBackups();
    }

    const stats = statSync(targetPath);
    return {
      filename,
      kind: inferBackupKind(filename),
      sizeBytes: stats.size,
      createdAt: stats.mtime.toISOString()
    };
  }

  createTemporaryDownloadSnapshot(adminPassword: string): { filePath: string; downloadName: string } {
    this.authService.verifyAdminPassword(adminPassword);
    this.ensureBackupsDir();
    const db = getSqliteDatabase(this.dbPath);
    const downloadName = `mailbox-backup-${formatTimestamp()}.db`;
    const tempPath = join(this.backupsDir, `.tmp-${randomUUID()}.db`);
    db.exec(`VACUUM INTO '${escapeSqlLiteral(tempPath)}'`);
    return { filePath: tempPath, downloadName };
  }

  listBackups(): BackupFileInfo[] {
    if (!existsSync(this.backupsDir)) return [];

    return readdirSync(this.backupsDir)
      .filter((name) => SAFE_BACKUP_FILENAME.test(name))
      .map((filename) => {
        const stats = statSync(join(this.backupsDir, filename));
        return {
          filename,
          kind: inferBackupKind(filename),
          sizeBytes: stats.size,
          createdAt: stats.mtime.toISOString()
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  resolveBackupPath(filename: string): string {
    if (!SAFE_BACKUP_FILENAME.test(filename)) {
      throw new AppError("Nome de backup invalido", 400);
    }

    const fullPath = join(this.backupsDir, filename);
    if (!existsSync(fullPath)) {
      throw new AppError("Arquivo de backup nao encontrado", 404);
    }

    return fullPath;
  }

  verifyDownloadAccess(filename: string, adminPassword: string): string {
    this.authService.verifyAdminPassword(adminPassword);
    return this.resolveBackupPath(filename);
  }

  deleteBackup(filename: string, adminPassword: string): void {
    this.authService.verifyAdminPassword(adminPassword);
    const fullPath = this.resolveBackupPath(filename);
    rmSync(fullPath, { force: true });
  }

  restoreFromBackupFile(filename: string, adminPassword: string): { safetyBackup: BackupFileInfo } {
    this.authService.verifyAdminPassword(adminPassword);
    const sourcePath = this.resolveBackupPath(filename);
    return this.performRestoreFromPath(sourcePath);
  }

  restoreFromBuffer(buffer: Buffer, adminPassword: string): { safetyBackup: BackupFileInfo } {
    this.authService.verifyAdminPassword(adminPassword);
    if (!buffer || buffer.length < 100) {
      throw new AppError("Arquivo de backup invalido ou vazio", 400);
    }

    this.ensureBackupsDir();
    const tempPath = join(this.backupsDir, `.restore-${randomUUID()}.db`);
    try {
      writeFileSync(tempPath, buffer);
      return this.performRestoreFromPath(tempPath);
    } finally {
      rmSync(tempPath, { force: true });
    }
  }

  ensureDailyBackup(): BackupFileInfo | null {
    const today = new Date().toISOString().slice(0, 10);
    const filename = `mailbox-auto-${today}.db`;
    const targetPath = join(this.backupsDir, filename);
    if (existsSync(targetPath)) {
      return null;
    }

    return this.createBackup("auto", filename);
  }

  private performRestoreFromPath(candidatePath: string): { safetyBackup: BackupFileInfo } {
    this.validateSqliteBackupFile(candidatePath);

    const safetyBackup = this.createBackup("pre-restore");

    closeSqliteDatabase(this.dbPath);

    try {
      rmSync(`${this.dbPath}-wal`, { force: true });
      rmSync(`${this.dbPath}-shm`, { force: true });
      copyFileSync(candidatePath, this.dbPath);
      // Reabre e garante migrations/tabelas (como workspace_settings) presentes.
      getSqliteDatabase(this.dbPath);
    } catch (error) {
      // Tenta recuperar o backup de emergencia se a copia falhar.
      try {
        const safetyPath = join(this.backupsDir, safetyBackup.filename);
        if (existsSync(safetyPath)) {
          copyFileSync(safetyPath, this.dbPath);
          getSqliteDatabase(this.dbPath);
        }
      } catch {
        // Preserva erro original.
      }
      throw new AppError(
        `Falha ao restaurar backup SQLite: ${error instanceof Error ? error.message : "Erro inesperado"}`,
        500
      );
    }

    return { safetyBackup };
  }

  private validateSqliteBackupFile(filePath: string): void {
    let probe: DatabaseSync | undefined;
    try {
      probe = new DatabaseSync(filePath, { readOnly: true });
      const integrity = probe.prepare("PRAGMA integrity_check").get() as { integrity_check?: string } | undefined;
      if (integrity?.integrity_check !== "ok") {
        throw new AppError("O arquivo enviado falhou na verificacao de integridade do SQLite", 400);
      }

      const tables = probe
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => String(row.name));

      const missingTables = REQUIRED_TABLES.filter((table) => !tables.includes(table));
      if (missingTables.length > 0) {
        throw new AppError(
          `Arquivo SQLite nao pertence ao MAILBOX (tabelas ausentes: ${missingTables.join(", ")})`,
          400
        );
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("O arquivo enviado nao e um banco SQLite valido", 400);
    } finally {
      try {
        probe?.close();
      } catch {
        // Ignore close errors.
      }
    }
  }

  private pruneAutoBackups(): void {
    const autoBackups = this.listBackups().filter((item) => item.kind === "auto");
    for (const stale of autoBackups.slice(AUTO_BACKUP_RETENTION)) {
      rmSync(join(this.backupsDir, stale.filename), { force: true });
    }
  }
}

export function startDailyBackupScheduler(): void {
  if (process.env.NODE_ENV === "test") return;

  const run = () => {
    try {
      new DatabaseBackupService().ensureDailyBackup();
    } catch (error) {
      console.error("Falha ao gerar backup automatico diario do SQLite:", error);
    }
  };

  run();
  const timer = setInterval(run, 60 * 60 * 1000);
  timer.unref();
}
