import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";
import { TeamRepository } from "../repositories/TeamRepository.js";
import { createTeamSchema, transferTeamSchema } from "../schemas/teamSchemas.js";
import { CreateTeamService } from "../services/CreateTeamService.js";
import { DeleteTeamService } from "../services/DeleteTeamService.js";
import { ListTeamsService } from "../services/ListTeamsService.js";
import { TransferTeamContactsService } from "../services/TransferTeamContactsService.js";

export class TeamController {
  async index(_request: Request, response: Response): Promise<Response> {
    const teams = await new ListTeamsService().execute();
    return response.json(teams);
  }

  async show(request: Request, response: Response): Promise<Response> {
    const team = await new TeamRepository().findById(request.params.id);
    if (!team) throw new AppError("Equipe nao encontrada", 404);
    return response.json(team);
  }

  async deletionCheck(request: Request, response: Response): Promise<Response> {
    const result = await new DeleteTeamService().checkDeletion(request.params.id);
    return response.json(result);
  }

  async create(request: Request, response: Response): Promise<Response> {
    const input = createTeamSchema.parse(request.body);
    const team = await new CreateTeamService().execute(input);
    return response.status(201).json(team);
  }

  async transfer(request: Request, response: Response): Promise<Response> {
    const input = transferTeamSchema.parse(request.body);
    const service = new TransferTeamContactsService();
    const job = await service.startJob({
      sourceTeamId: request.params.id,
      targetTeamId: input.targetTeamId,
      deleteSourceTeam: input.deleteSourceTeam
    });
    return response.status(202).json(job);
  }

  async delete(request: Request, response: Response): Promise<Response> {
    const confirmWithMembers = request.query.confirmWithMembers === "true";
    await new DeleteTeamService().execute(request.params.id, { confirmWithMembers });
    return response.status(204).send();
  }
}
