import { AppError } from "../../../shared/errors/AppError.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { TeamRepository } from "../repositories/TeamRepository.js";
import { isLocalOnlyTeam } from "../constants/localOnlyTeam.js";

export class DeleteTeamService {
  constructor(
    private readonly teamRepository = new TeamRepository(),
    private readonly contactRepository = new ContactRepository()
  ) {}

  async execute(id: string): Promise<void> {
    const team = await this.teamRepository.findById(id);
    if (!team) {
      throw new AppError("Equipe nao encontrada", 404);
    }

    if (isLocalOnlyTeam(team.name)) {
      throw new AppError("A equipe SEM-EQUIPE e gerenciada automaticamente", 409);
    }

    const contacts = await this.contactRepository.findAll();
    if (contacts.some((contact) => contact.teamId === id)) {
      throw new AppError("Nao e possivel excluir uma equipe com contatos vinculados", 409);
    }

    await this.teamRepository.delete(id);
  }
}
