import { AppError } from "../../../shared/errors/AppError.js";
import { slugify } from "../../../shared/utils/slugify.js";
import { Team } from "../entities/Team.js";
import { TeamRepository } from "../repositories/TeamRepository.js";

type CreateTeamInput = {
  name: string;
  active?: boolean;
};

export class CreateTeamService {
  constructor(private readonly teamRepository = new TeamRepository()) {}

  async execute(input: CreateTeamInput) {
    const slug = slugify(input.name);
    if (await this.teamRepository.findBySlug(slug)) {
      throw new AppError("Equipe ja existe", 409);
    }

    return this.teamRepository.save(new Team(input));
  }
}
