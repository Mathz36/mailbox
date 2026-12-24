import { AppError } from "../../../shared/errors/AppError.js";
import { slugify } from "../../../shared/utils/slugify.js";
import { isLocalOnlyTeam } from "../constants/localOnlyTeam.js";
import { Team } from "../entities/Team.js";
import { TeamRepository } from "../repositories/TeamRepository.js";

type CreateTeamInput = {
  name: string;
};

export class CreateTeamService {
  constructor(private readonly teamRepository = new TeamRepository()) {}

  async execute(input: CreateTeamInput) {
    if (isLocalOnlyTeam(input.name)) {
      throw new AppError("A equipe SEM-EQUIPE e gerenciada automaticamente", 409);
    }

    const slug = slugify(input.name);
    if (!slug) {
      throw new AppError("Nome da equipe invalido", 400);
    }

    if (await this.teamRepository.findBySlug(slug)) {
      throw new AppError("Equipe ja existe", 409);
    }

    return this.teamRepository.save(new Team(input));
  }
}
