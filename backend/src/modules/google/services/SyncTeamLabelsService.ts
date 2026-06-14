import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { createGoogleContactsProvider } from "../providers/createGoogleContactsProvider.js";

export class SyncTeamLabelsService {
  constructor(
    private readonly teamRepository = new TeamRepository(),
    private readonly provider = createGoogleContactsProvider()
  ) {}

  async execute() {
    const teams = await this.teamRepository.findAll();
    const activeTeams = teams.filter((team) => team.active);

    for (const team of activeTeams) {
      // Sincroniza o nome do grupo no Google Workspace (usa googleGroupName ou nome da equipe)
      team.update({ googleGroupName: team.googleGroupName ?? team.name });
      await this.provider.syncTeamLabel(team);
      await this.teamRepository.update(team);
    }

    return { total: activeTeams.length, labels: ["Todos", ...activeTeams.map((team) => team.name)] };
  }
}
