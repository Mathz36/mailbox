import { JsonDatabase } from "../../../database/JsonDatabase.js";
import { getDatabaseFilePath } from "../../../shared/utils/paths.js";
import { SyncLog } from "../entities/SyncLog.js";

export class SyncLogRepository {
  private readonly database: JsonDatabase<SyncLog[]>;

  constructor(filePath = getDatabaseFilePath("sync-logs.json")) {
    this.database = new JsonDatabase<SyncLog[]>(filePath, []);
  }

  async findAll(): Promise<SyncLog[]> {
    const logs = await this.database.read();
    return logs.map((log) => new SyncLog(log));
  }

  async save(log: SyncLog): Promise<SyncLog> {
    await this.database.update((logs) => [log, ...logs.map((item) => new SyncLog(item))]);
    return log;
  }

  async clear(): Promise<void> {
    await this.database.write([]);
  }
}
