import { z } from "zod";

export const listSyncLogsSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  contact: z.string().trim().optional(),
  action: z.string().optional(),
  status: z.enum(["success", "error"]).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional()
});
