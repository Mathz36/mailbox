import { AppError } from "../../../shared/errors/AppError.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { EnsureLocalOnlyTeamService } from "../../teams/services/EnsureLocalOnlyTeamService.js";
import { Contact } from "../entities/Contact.js";
import { ContactRepository } from "../repositories/ContactRepository.js";

type CreateContactInput = {
  code: string;
  name: string;
  email: string;
  teamId?: string;
  active?: boolean;
};

export class CreateContactService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository()
  ) {}

  async execute(input: CreateContactInput) {
    await this.ensureUnique(input.code, input.email);

    const teamId = input.teamId ?? (await new EnsureLocalOnlyTeamService(this.teamRepository).execute()).id;

    if (!(await this.teamRepository.findById(teamId))) {
      throw new AppError("Equipe nao encontrada", 404);
    }

    const contact = new Contact({ ...input, teamId });
    return this.contactRepository.save(contact);
  }

  private async ensureUnique(code: string, email: string): Promise<void> {
    if (await this.contactRepository.findByCode(code)) {
      throw new AppError("Codigo do contato ja existe", 409);
    }

    if (await this.contactRepository.findByEmail(email)) {
      throw new AppError("E-mail do contato ja existe", 409);
    }
  }
}
