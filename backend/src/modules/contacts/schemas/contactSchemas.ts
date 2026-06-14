import { z } from "zod";

export const createContactSchema = z.object({
  code: z.string().trim().min(1, "Codigo e obrigatorio"),
  name: z.string().trim().min(1, "Nome e obrigatorio"),
  email: z.string().trim().email("E-mail invalido"),
  teamId: z.string().trim().min(1).optional(),
  active: z.boolean().optional()
});

export const updateContactSchema = createContactSchema.partial();

export const listContactsSchema = z.object({
  q: z.string().optional(),
  teamId: z.string().optional(),
  active: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true"))
});
