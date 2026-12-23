import { z } from "zod";
import { parseCsvWithHeaders } from "../../../shared/utils/csvParser.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { Team } from "../../teams/entities/Team.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { EnsureLocalOnlyTeamService } from "../../teams/services/EnsureLocalOnlyTeamService.js";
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

const requiredHeaders = ["codigo", "nome", "email", "equipe"] as const;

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
    const { headers, rows } = parseCsvWithHeaders(content);
    const errors: Array<{ line: number; reason: string }> = [];

    const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));
    if (headers.length === 0 || missingHeaders.length > 0) {
      errors.push({
        line: 1,
        reason:
          headers.length === 0
            ? "Arquivo CSV vazio"
            : `Cabecalho invalido; colunas obrigatorias ausentes: ${missingHeaders.join(", ")}`
      });
      return this.importLogRepository.save(
        new ImportLog({
          totalRows: rows.length,
          imported: 0,
          errors
        })
      );
    }

    if (rows.length === 0) {
      errors.push({
        line: 1,
        reason: "Arquivo CSV nao contem linhas de contatos para importar"
      });
      return this.importLogRepository.save(
        new ImportLog({
          totalRows: 0,
          imported: 0,
          errors
        })
      );
    }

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

    const [existingTeams, existingContacts] = await Promise.all([
      this.teamRepository.findAll(),
      this.contactRepository.findAll()
    ]);

    const teamsByName = new Map<string, Team>();
    for (const team of existingTeams) {
      teamsByName.set(team.name.toLowerCase(), team);
    }
    const existingByEmail = new Map(existingContacts.map((contact) => [contact.email, contact]));

    const contacts: Contact[] = [];

    for (const row of validRows) {
      let team = teamsByName.get(row.equipe.toLowerCase());
      if (!team) {
        if (isLocalOnlyTeam(row.equipe)) {
          team = await new EnsureLocalOnlyTeamService(this.teamRepository).execute(existingTeams);
        } else {
          team = await this.teamRepository.save(new Team({ name: row.equipe }));
          existingTeams.push(team);
        }
        teamsByName.set(team.name.toLowerCase(), team);
      }

      const previous = existingByEmail.get(row.email);
      contacts.push(
        new Contact({
          id: previous?.id,
          code: row.codigo,
          name: row.nome,
          email: row.email,
          teamId: team.id,
          active: true,
          googleResourceName: previous?.googleResourceName,
          lastSyncedAt: previous?.lastSyncedAt,
          createdAt: previous?.createdAt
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
