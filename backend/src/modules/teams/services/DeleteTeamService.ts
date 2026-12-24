import { AppError } from "../../../shared/errors/AppError.js";
import { ContactRepository } from "../../contacts/repositories/ContactRepository.js";
import { createGoogleContactsProvider } from "../../google/providers/createGoogleContactsProvider.js";
import type { GoogleContactsProvider } from "../../google/providers/GoogleContactsProvider.js";
import { isLocalOnlyTeam } from "../constants/localOnlyTeam.js";
import { TeamRepository } from "../repositories/TeamRepository.js";
import { EnsureLocalOnlyTeamService } from "./EnsureLocalOnlyTeamService.js";

export type TeamDeletionCheckResult = {
  team: {
    id: string;
    name: string;
    slug: string;
    googleGroupName?: string;
  };
  groupExistsInWorkspace: boolean;
  localContacts: Array<{
    id: string;
    code: string;
    name: string;
    displayName: string;
    email: string;
  }>;
  workspaceMembers: string[];
  hasMembers: boolean;
};

export type DeleteTeamOptions = {
  confirmWithMembers?: boolean;
};

export class DeleteTeamService {
  constructor(
    private readonly teamRepository = new TeamRepository(),
    private readonly contactRepository = new ContactRepository(),
    private readonly googleContactsProvider: GoogleContactsProvider = createGoogleContactsProvider()
  ) {}

  async checkDeletion(id: string): Promise<TeamDeletionCheckResult> {
    const team = await this.teamRepository.findById(id);
    if (!team) {
      throw new AppError("Equipe nao encontrada", 404);
    }

    if (isLocalOnlyTeam(team.name)) {
      throw new AppError("A equipe SEM-EQUIPE e gerenciada automaticamente", 409);
    }

    const localContacts = await this.contactRepository.findByTeamId(id);
    let groupExistsInWorkspace = false;
    let workspaceMembers: string[] = [];

    try {
      groupExistsInWorkspace = await this.googleContactsProvider.teamGroupExists(team);
      if (groupExistsInWorkspace) {
        workspaceMembers = await this.googleContactsProvider.listTeamMemberEmails(team);
      }
    } catch (error) {
      if (team.googleGroupName) {
        throw error;
      }
      // Se a equipe nunca foi sincronizada e o Workspace nao esta configurado, permite checagem local.
      groupExistsInWorkspace = false;
      workspaceMembers = [];
    }

    return {
      team: {
        id: team.id,
        name: team.name,
        slug: team.slug,
        googleGroupName: team.googleGroupName
      },
      groupExistsInWorkspace,
      localContacts: localContacts.map((contact) => ({
        id: contact.id,
        code: contact.code,
        name: contact.name,
        displayName: contact.displayName,
        email: contact.email
      })),
      workspaceMembers,
      hasMembers: localContacts.length > 0 || workspaceMembers.length > 0
    };
  }

  async execute(id: string, options: DeleteTeamOptions = {}): Promise<void> {
    const check = await this.checkDeletion(id);
    const team = (await this.teamRepository.findById(id))!;

    if (check.hasMembers && !options.confirmWithMembers) {
      throw new AppError(
        `A equipe ${team.name} possui membros vinculados. Confirme para excluir somente o grupo (os contatos serao mantidos e movidos para SEM-EQUIPE).`,
        409,
        {
          code: "TEAM_HAS_MEMBERS",
          localContacts: check.localContacts,
          workspaceMembers: check.workspaceMembers
        }
      );
    }

    if (!check.groupExistsInWorkspace) {
      if (team.googleGroupName && !options.confirmWithMembers) {
        throw new AppError(`Grupo da equipe ${team.name} nao encontrado no diretorio do Google Workspace`, 409);
      }

      await this.reassignLocalContactsToNoTeam(id, check.localContacts.length);
      await this.teamRepository.delete(id);
      return;
    }

    let deletedFromWorkspace = false;
    try {
      // Exclui SOMENTE o grupo no Google Workspace (nunca exclui os contatos/membros do diretorio).
      await this.googleContactsProvider.deleteTeamGroup(team);
      deletedFromWorkspace = true;
      await this.reassignLocalContactsToNoTeam(id, check.localContacts.length);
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

  private async reassignLocalContactsToNoTeam(teamId: string, localCount: number): Promise<void> {
    if (localCount <= 0) return;
    const noTeam = await new EnsureLocalOnlyTeamService(this.teamRepository).execute();
    await this.contactRepository.reassignTeam(teamId, noTeam.id);
  }
}
