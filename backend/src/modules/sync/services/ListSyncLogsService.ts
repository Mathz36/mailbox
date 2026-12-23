import { SyncLogRepository } from "../repositories/SyncLogRepository.js";
import { translateSyncAction, translateSyncMessage } from "../utils/translateSyncLog.js";

export type ListSyncLogsFilters = {
  date?: string;
  contact?: string;
  action?: string;
  status?: "success" | "error";
  page?: number;
  limit?: number;
};

const actionAliases: Record<string, string[]> = {
  syncTeamGroup: ["syncTeamGroup", "syncTeamLabel"],
  deleteTeamGroup: ["deleteTeamGroup", "deleteTeamLabel"],
  addContactToGroup: ["addContactToGroup", "addContactToLabel"],
  removeContactFromGroup: ["removeContactFromGroup", "removeContactFromLabel"]
};

export class ListSyncLogsService {
  constructor(private readonly syncLogRepository = new SyncLogRepository()) {}

  async execute(filters: ListSyncLogsFilters = {}) {
    const page = Math.max(filters.page ?? 1, 1);
    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 100);
    const contactSearch = filters.contact?.trim().toLocaleLowerCase("pt-BR");
    const allowedActions = filters.action ? (actionAliases[filters.action] ?? [filters.action]) : undefined;

    const logs = (await this.syncLogRepository.findAll())
      .filter((log) => !filters.date || log.createdAt.startsWith(filters.date))
      .filter((log) => {
        if (!contactSearch) return true;

        const searchableContactData = `${log.message} ${JSON.stringify(log.metadata ?? {})}`
          .toLocaleLowerCase("pt-BR");
        return searchableContactData.includes(contactSearch);
      })
      .filter((log) => !allowedActions || allowedActions.includes(log.action))
      .filter((log) => !filters.status || log.status === filters.status);

    const total = logs.length;
    const totalPages = Math.max(Math.ceil(total / limit), 1);
    const start = (page - 1) * limit;
    const items = logs.slice(start, start + limit).map((log) => ({
      ...log,
      actionLabel: translateSyncAction(log.action),
      message: translateSyncMessage(log.message)
    }));

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1
      }
    };
  }
}
