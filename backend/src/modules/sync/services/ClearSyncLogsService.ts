import { SyncLogRepository } from "../repositories/SyncLogRepository.js";

export class ClearSyncLogsService {
  constructor(private readonly syncLogRepository = new SyncLogRepository()) {}

  async execute(): Promise<void> {
    await this.syncLogRepository.clear();
  }
}
