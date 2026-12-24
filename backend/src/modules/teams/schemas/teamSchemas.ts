import { z } from "zod";

export const createTeamSchema = z.object({
  name: z.string().trim().min(1, "Nome e obrigatorio")
});

export const transferTeamSchema = z.object({
  targetTeamId: z.string().trim().min(1, "Equipe de destino e obrigatoria"),
  deleteSourceTeam: z.boolean().optional().default(false)
});
