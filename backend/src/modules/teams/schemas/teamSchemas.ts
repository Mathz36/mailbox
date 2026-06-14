import { z } from "zod";

export const createTeamSchema = z.object({
  name: z.string().trim().min(1, "Nome e obrigatorio"),
  active: z.boolean().optional()
});

export const updateTeamSchema = createTeamSchema.partial();
