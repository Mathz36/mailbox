import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";
import { createTeamSchema, updateTeamSchema } from "../schemas/teamSchemas.js";
import { TeamRepository } from "../repositories/TeamRepository.js";
import { CreateTeamService } from "../services/CreateTeamService.js";
import { DeleteTeamService } from "../services/DeleteTeamService.js";
import { ListTeamsService } from "../services/ListTeamsService.js";
import { UpdateTeamService } from "../services/UpdateTeamService.js";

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

  async create(request: Request, response: Response): Promise<Response> {
    const input = createTeamSchema.parse(request.body);
    const team = await new CreateTeamService().execute(input);
    return response.status(201).json(team);
  }

  async update(request: Request, response: Response): Promise<Response> {
    const input = updateTeamSchema.parse(request.body);
    const team = await new UpdateTeamService().execute(request.params.id, input);
    return response.json(team);
  }

  async delete(request: Request, response: Response): Promise<Response> {
    await new DeleteTeamService().execute(request.params.id);
    return response.status(204).send();
  }
}
