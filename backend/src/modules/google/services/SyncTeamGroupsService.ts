import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import type { GoogleContactsProvider } from "../providers/GoogleContactsProvider.js";
import { createGoogleContactsProvider } from "../providers/createGoogleContactsProvider.js";
import {
  createSyncJob,
  enqueueWorkspaceOperation,
  getSyncDelayMs,
  sleep,
  type SyncJobSnapshot
} from "./WorkspaceSyncQueue.js";

export type SyncTeamGroupsResult = {
  total: number;
  synced: number;
  failed: number;
  groups: string[];
  errors: Array<{ teamId: string; name: string; message: string }>;
};

export class SyncTeamGroupsService {
  constructor(
    private readonly teamRepository = new TeamRepository(),
    private readonly provider: GoogleContactsProvider = createGoogleContactsProvider(),
    private readonly syncLogRepository = new SyncLogRepository()
  ) {}

  async execute(job?: SyncJobSnapshot): Promise<SyncTeamGroupsResult> {
    const run = async (): Promise<SyncTeamGroupsResult> => {
      const teams = (await this.teamRepository.findAll()).filter((team) => !isLocalOnlyTeam(team.name));
      const delayMs = getSyncDelayMs();
      const groups: string[] = [];
      const errors: SyncTeamGroupsResult["errors"] = [];

      for (const [index, team] of teams.entries()) {
        const jobItem = job?.items.find((item) => item.id === `team:${team.id}`);
        if (job && jobItem) {
          job.currentItem = jobItem.label;
          jobItem.status = "processing";
        }

        try {
          await this.provider.syncTeamGroup(team);
          team.update({ googleGroupName: team.googleGroupName ?? team.name });
          await this.teamRepository.update(team);
          groups.push(team.name);
          if (job && jobItem) {
            jobItem.status = "success";
            job.succeeded += 1;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "Erro inesperado";
          errors.push({ teamId: team.id, name: team.name, message });
          if (job && jobItem) {
            jobItem.status = "error";
            jobItem.message = message;
            job.failed += 1;
          }
          await this.syncLogRepository
            .save(
              new SyncLog({
                action: "syncTeamGroup",
                status: "error",
                message: `Falha ao sincronizar grupo da equipe ${team.name}: ${message}`,
                metadata: { teamId: team.id, teamName: team.name }
              })
            )
            .catch(() => undefined);
        } finally {
          if (job) job.processed += 1;
        }

        if (delayMs > 0 && index < teams.length - 1) {
          await sleep(delayMs);
        }
      }

      return {
        total: teams.length,
        synced: groups.length,
        failed: errors.length,
        groups,
        errors
      };
    };

    return job ? run() : enqueueWorkspaceOperation(run);
  }

  async startJob(): Promise<SyncJobSnapshot> {
    const teams = (await this.teamRepository.findAll()).filter((team) => !isLocalOnlyTeam(team.name));
    return createSyncJob(
      "sync_teams",
      "Sincronizar grupos de equipes no Google Workspace",
      teams.map((team) => ({ id: `team:${team.id}`, label: `Equipe: ${team.name}` })),
      async (job) => {
        const result = await this.execute(job);
        return result as unknown as Record<string, unknown>;
      }
    );
  }
}
