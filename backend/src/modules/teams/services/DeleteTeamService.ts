import { AppError } from "../../../shared/errors/AppError.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { TeamRepository } from "../repositories/TeamRepository.js";

export class DeleteTeamService {
  constructor(
    private readonly teamRepository = new TeamRepository(),
    private readonly contactRepository = new ContactRepository()
  ) {}

  async execute(id: string): Promise<void> {
    if (!(await this.teamRepository.findById(id))) {
      throw new AppError("Equipe nao encontrada", 404);
    }

    const contacts = await this.contactRepository.findAll();
    if (contacts.some((contact) => contact.teamId === id)) {
      throw new AppError("Nao e possivel excluir uma equipe com contatos vinculados", 409);
    }

    await this.teamRepository.delete(id);
  }
}
