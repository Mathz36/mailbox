import { AppError } from "../../../shared/errors/AppError.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { createGoogleContactsProvider } from "../../google/providers/createGoogleContactsProvider.js";
import type { GoogleContactsProvider } from "../../google/providers/GoogleContactsProvider.js";
import { TeamRepository } from "../repositories/TeamRepository.js";
import { isLocalOnlyTeam } from "../constants/localOnlyTeam.js";

export class DeleteTeamService {
  constructor(
    private readonly teamRepository = new TeamRepository(),
    private readonly contactRepository = new ContactRepository(),
    private readonly googleContactsProvider: GoogleContactsProvider = createGoogleContactsProvider()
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

    const existsInWorkspace = await this.googleContactsProvider.teamGroupExists(team);
    if (!existsInWorkspace) {
      if (team.googleGroupName) {
        throw new AppError(`Grupo da equipe ${team.name} nao encontrado no diretorio do Google Workspace`, 409);
      }

      // Equipe criada apenas localmente (nunca sincronizada no Workspace) pode ser excluida localmente.
      await this.teamRepository.delete(id);
      return;
    }

    let deletedFromWorkspace = false;
    try {
      await this.googleContactsProvider.deleteTeamGroup(team);
      deletedFromWorkspace = true;
      await this.teamRepository.delete(id);
    } catch (error) {
      if (deletedFromWorkspace) {
        try {
          await this.googleContactsProvider.syncTeamGroup(team);
        } catch {
          // Preserva o erro original; a falha de compensacao fica para reconciliacao manual.
        }
      }
      throw error;
    }
  }
}
