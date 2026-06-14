import { z } from "zod";
import { parseCsv } from "../../../shared/utils/csvParser.js";
import { Team } from "../../teams/entities/Team.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { Contact } from "../entities/Contact.js";
import { ContactRepository } from "../repositories/ContactRepository.js";
import { ImportLog } from "../../imports/entities/ImportLog.js";
import { ImportLogRepository } from "../../imports/repositories/ImportLogRepository.js";

type ValidImportRow = {
  line: number;
  codigo: string;
  nome: string;
  email: string;
  equipe: string;
};

const rowSchema = z.object({
  codigo: z.string().trim().min(1, "Codigo e obrigatorio"),
  nome: z.string().trim().min(1, "Nome e obrigatorio"),
  email: z.string().trim().email("E-mail invalido"),
  equipe: z.string().trim().min(1, "Equipe e obrigatoria")
});

export class ImportContactsCsvService {
  constructor(
    private readonly contactRepository = new ContactRepository(),
    private readonly teamRepository = new TeamRepository(),
    private readonly importLogRepository = new ImportLogRepository()
  ) {}

  async execute(content: string): Promise<ImportLog> {
    const rows = parseCsv(content);
    const errors: Array<{ line: number; reason: string }> = [];
    const validRows: ValidImportRow[] = [];
    const csvCodes = new Map<string, number>();
    const csvEmails = new Map<string, number>();

    for (const [index, row] of rows.entries()) {
      const line = index + 2;
      const parsed = rowSchema.safeParse(row);

      if (!parsed.success) {
        errors.push({ line, reason: parsed.error.issues.map((issue) => issue.message).join("; ") });
        continue;
      }

      const input = parsed.data;
      const code = input.codigo.trim();
      const email = input.email.trim().toLowerCase();

      const firstCodeLine = csvCodes.get(code);
      if (firstCodeLine) {
        errors.push({ line, reason: `Codigo duplicado no CSV; primeira ocorrencia na linha ${firstCodeLine}` });
        continue;
      }
      csvCodes.set(code, line);

      const firstEmailLine = csvEmails.get(email);
      if (firstEmailLine) {
        errors.push({ line, reason: `E-mail duplicado no CSV; primeira ocorrencia na linha ${firstEmailLine}` });
        continue;
      }
      csvEmails.set(email, line);

      validRows.push({
        line,
        codigo: code,
        nome: input.nome.trim(),
        email,
        equipe: input.equipe.trim()
      });
    }

    if (errors.length > 0) {
      return this.importLogRepository.save(
        new ImportLog({
          totalRows: rows.length,
          imported: 0,
          errors
        })
      );
    }

    const teamsByName = new Map<string, Team>();
    const existingTeams = await this.teamRepository.findAll();
    for (const team of existingTeams) {
      teamsByName.set(team.name.toLowerCase(), team);
    }

    const contacts: Contact[] = [];

    for (const row of validRows) {
      let team = teamsByName.get(row.equipe.toLowerCase());
      if (!team) {
        team = await this.teamRepository.save(new Team({ name: row.equipe }));
        teamsByName.set(team.name.toLowerCase(), team);
      }

      contacts.push(
        new Contact({
          code: row.codigo,
          name: row.nome,
          email: row.email,
          teamId: team.id,
          active: true
        })
      );
    }

    await this.contactRepository.replaceAll(contacts);

    const log = new ImportLog({
      totalRows: rows.length,
      imported: validRows.length,
      errors
    });

    return this.importLogRepository.save(log);
  }
}
