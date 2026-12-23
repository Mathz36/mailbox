import { SyncLog } from "../../sync/entities/SyncLog.js";
import { SyncLogRepository } from "../../sync/repositories/SyncLogRepository.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import type { GoogleContactsProvider } from "../providers/GoogleContactsProvider.js";
import { createGoogleContactsProvider } from "../providers/createGoogleContactsProvider.js";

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

  async execute(): Promise<SyncTeamGroupsResult> {
    const teams = await this.teamRepository.findAll();
    const activeTeams = teams.filter((team) => team.active && !isLocalOnlyTeam(team.name));
    const groups: string[] = [];
    const errors: SyncTeamGroupsResult["errors"] = [];

    for (const team of activeTeams) {
      try {
        await this.provider.syncTeamGroup(team);
        team.update({ googleGroupName: team.googleGroupName ?? team.name });
        await this.teamRepository.update(team);
        groups.push(team.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Erro inesperado";
        errors.push({ teamId: team.id, name: team.name, message });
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
      }
    }

    return {
      total: activeTeams.length,
      synced: groups.length,
      failed: errors.length,
      groups,
      errors
    };
  }
}
