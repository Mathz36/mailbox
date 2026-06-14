import { AppError } from "../../../shared/errors/AppError.js";
import { slugify } from "../../../shared/utils/slugify.js";
import { TeamRepository } from "../repositories/TeamRepository.js";

type UpdateTeamInput = {
  name?: string;
  active?: boolean;
};

export class UpdateTeamService {
  constructor(private readonly teamRepository = new TeamRepository()) {}

  async execute(id: string, input: UpdateTeamInput) {
    const team = await this.teamRepository.findById(id);
    if (!team) {
      throw new AppError("Equipe nao encontrada", 404);
    }

    if (input.name) {
      const existing = await this.teamRepository.findBySlug(slugify(input.name));
      if (existing && existing.id !== id) {
        throw new AppError("Equipe ja existe", 409);
      }
    }

    team.update(input);
    return this.teamRepository.update(team);
  }
}
