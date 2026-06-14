import { join } from "node:path";
import { JsonDatabase } from "../../../database/JsonDatabase.js";
import { SyncLog } from "../entities/SyncLog.js";

export class SyncLogRepository {
  private readonly database = new JsonDatabase<SyncLog[]>(
    join(process.cwd(), "src", "database", "sync-logs.json"),
    []
  );

  async findAll(): Promise<SyncLog[]> {
    const logs = await this.database.read();
    return logs.map((log) => new SyncLog(log));
  }

  async save(log: SyncLog): Promise<SyncLog> {
    const logs = await this.findAll();
    logs.unshift(log);
    await this.database.write(logs);
    return log;
  }

  async clear(): Promise<void> {
    await this.database.write([]);
  }
}
