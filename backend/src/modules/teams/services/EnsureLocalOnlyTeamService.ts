import { LOCAL_ONLY_TEAM_NAME, isLocalOnlyTeam } from "../constants/localOnlyTeam.js";
import { Team } from "../entities/Team.js";
import { TeamRepository } from "../repositories/TeamRepository.js";

export class EnsureLocalOnlyTeamService {
  constructor(private readonly teamRepository = new TeamRepository()) {}

  async execute(knownTeams?: Team[]): Promise<Team> {
    const teams = knownTeams ?? await this.teamRepository.findAll();
    const existing = teams.find((team) => isLocalOnlyTeam(team.name));
    if (existing) return existing;

    const noTeam = new Team({ name: LOCAL_ONLY_TEAM_NAME, active: false });
    await this.teamRepository.save(noTeam);
    teams.push(noTeam);
    return noTeam;
  }
}
