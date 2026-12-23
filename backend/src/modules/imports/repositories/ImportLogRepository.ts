import { JsonDatabase } from "../../../database/JsonDatabase.js";
import { getDatabaseFilePath } from "../../../shared/utils/paths.js";
import { ImportLog } from "../entities/ImportLog.js";

export class ImportLogRepository {
  private readonly database: JsonDatabase<ImportLog[]>;

  constructor(filePath = getDatabaseFilePath("import-logs.json")) {
    this.database = new JsonDatabase<ImportLog[]>(filePath, []);
  }

  async findAll(): Promise<ImportLog[]> {
    const logs = await this.database.read();
    return logs.map((log) => new ImportLog(log));
  }

  async save(log: ImportLog): Promise<ImportLog> {
    await this.database.update((logs) => [log, ...logs.map((item) => new ImportLog(item))]);
    return log;
  }
}
