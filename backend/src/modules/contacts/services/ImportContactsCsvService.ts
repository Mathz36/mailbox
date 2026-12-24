import { z } from "zod";
import { parseCsvWithHeaders } from "../../../shared/utils/csvParser.js";
import { ImportLog, type ImportError, type ImportMode } from "../../imports/entities/ImportLog.js";
import { ImportLogRepository } from "../../imports/repositories/ImportLogRepository.js";
import { isLocalOnlyTeam } from "../../teams/constants/localOnlyTeam.js";
import { Team } from "../../teams/entities/Team.js";
import { TeamRepository } from "../../teams/repositories/TeamRepository.js";
import { EnsureLocalOnlyTeamService } from "../../teams/services/EnsureLocalOnlyTeamService.js";
import { Contact } from "../entities/Contact.js";
import { ContactRepository } from "../repositories/ContactRepository.js";

type ValidImportRow = {
  line: number;
  codigo: string;
  nome: string;
  email: string;
  equipe: string;
};

export type CsvDiffUpdate = {
  email: string;
  before: { code: string; name: string; team: string };
  after: { code: string; name: string; team: string };
};

export type CsvImportPreview = {
  mode: ImportMode;
  totalRows: number;
  valid: boolean;
  errors: ImportError[];
  newTeams: string[];
  toAdd: Array<{ code: string; name: string; email: string; team: string }>;
  toUpdate: CsvDiffUpdate[];
  unchanged: number;
  toRemove: Array<{ code: string; name: string; email: string; team: string }>;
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

  async preview(content: string, mode: ImportMode = "merge"): Promise<CsvImportPreview> {
    const analysis = await this.analyze(content, mode);
    return analysis.preview;
  }

  async execute(content: string, mode: ImportMode = "merge"): Promise<ImportLog> {
    const analysis = await this.analyze(content, mode);

    if (!analysis.preview.valid) {
      return this.importLogRepository.save(
        new ImportLog({
          mode,
          totalRows: analysis.preview.totalRows,
          imported: 0,
          added: 0,
          updated: 0,
          removed: 0,
          errors: analysis.preview.errors
        })
      );
    }

    const { validRows, existingTeams, existingContacts } = analysis;
    const teamsByName = new Map<string, Team>();
    for (const team of existingTeams) {
      teamsByName.set(team.name.toLowerCase(), team);
    }

    const ensureTeam = async (name: string): Promise<Team> => {
      const existing = teamsByName.get(name.toLowerCase());
      if (existing) return existing;

      const created = isLocalOnlyTeam(name)
        ? await new EnsureLocalOnlyTeamService(this.teamRepository).execute(existingTeams)
        : await this.teamRepository.save(new Team({ name }));

      if (!existingTeams.some((t) => t.id === created.id)) {
        existingTeams.push(created);
      }
      teamsByName.set(created.name.toLowerCase(), created);
      return created;
    };

    const existingByEmail = new Map(existingContacts.map((contact) => [contact.email, contact]));
    const importedEmails = new Set<string>();
    const nextContacts: Contact[] = [];

    for (const row of validRows) {
      const team = await ensureTeam(row.equipe);
      const previous = existingByEmail.get(row.email);
      importedEmails.add(row.email);

      nextContacts.push(
        new Contact({
          id: previous?.id,
          code: row.codigo,
          name: row.nome,
          email: row.email,
          teamId: team.id,
          googleResourceName: previous?.googleResourceName,
          lastSyncedAt: previous?.lastSyncedAt,
          createdAt: previous?.createdAt
        })
      );
    }

    if (mode === "merge") {
      for (const existing of existingContacts) {
        if (!importedEmails.has(existing.email)) {
          nextContacts.push(existing);
        }
      }
    }

    await this.contactRepository.replaceAll(nextContacts);

    const log = new ImportLog({
      mode,
      totalRows: analysis.preview.totalRows,
      imported: validRows.length,
      added: analysis.preview.toAdd.length,
      updated: analysis.preview.toUpdate.length,
      removed: analysis.preview.toRemove.length,
      errors: []
    });

    return this.importLogRepository.save(log);
  }

  private async analyze(content: string, mode: ImportMode) {
    const { headers, rows } = parseCsvWithHeaders(content);
    const [existingTeams, existingContacts] = await Promise.all([
      this.teamRepository.findAll(),
      this.contactRepository.findAll()
    ]);

    const errors: ImportError[] = [];
    const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));

    if (headers.length === 0 || missingHeaders.length > 0) {
      errors.push({
        line: 1,
        reason:
          headers.length === 0
            ? "Arquivo CSV vazio"
            : `Cabecalho invalido; colunas obrigatorias ausentes: ${missingHeaders.join(", ")}`
      });
      return {
        validRows: [] as ValidImportRow[],
        existingTeams,
        existingContacts,
        preview: {
          mode,
          totalRows: rows.length,
          valid: false,
          errors,
          newTeams: [],
          toAdd: [],
          toUpdate: [],
          unchanged: 0,
          toRemove: []
        }
      };
    }

    if (rows.length === 0) {
      errors.push({
        line: 1,
        reason: "Arquivo CSV nao contem linhas de contatos para importar"
      });
      return {
        validRows: [] as ValidImportRow[],
        existingTeams,
        existingContacts,
        preview: {
          mode,
          totalRows: 0,
          valid: false,
          errors,
          newTeams: [],
          toAdd: [],
          toUpdate: [],
          unchanged: 0,
          toRemove: []
        }
      };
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

    // No modo mesclar, valida colisao de codigo com contatos existentes que NAO estao no CSV.
    if (mode === "merge") {
      const csvEmailSet = new Set(validRows.map((row) => row.email));
      const keptByCode = new Map<string, Contact>();
      for (const existing of existingContacts) {
        if (!csvEmailSet.has(existing.email)) {
          keptByCode.set(existing.code, existing);
        }
      }

      for (const row of validRows) {
        const conflict = keptByCode.get(row.codigo);
        if (conflict) {
          errors.push({
            line: row.line,
            reason: `Codigo "${row.codigo}" ja pertence ao contato existente ${conflict.email}`
          });
        }
      }
    }

    const teamNameById = new Map(existingTeams.map((team) => [team.id, team.name]));
    const knownTeamNamesLower = new Set(existingTeams.map((team) => team.name.toLowerCase()));
    const existingByEmail = new Map(existingContacts.map((contact) => [contact.email, contact]));

    const newTeamsSet = new Map<string, string>();
    const toAdd: CsvImportPreview["toAdd"] = [];
    const toUpdate: CsvDiffUpdate[] = [];
    let unchanged = 0;

    for (const row of validRows) {
      if (!knownTeamNamesLower.has(row.equipe.toLowerCase())) {
        newTeamsSet.set(row.equipe.toLowerCase(), row.equipe);
      }

      const existing = existingByEmail.get(row.email);
      if (!existing) {
        toAdd.push({ code: row.codigo, name: row.nome, email: row.email, team: row.equipe });
        continue;
      }

      const existingTeamName = existing.teamId ? (teamNameById.get(existing.teamId) ?? "") : "";
      const changed =
        existing.code !== row.codigo ||
        existing.name !== row.nome ||
        existingTeamName.toLowerCase() !== row.equipe.toLowerCase();

      if (changed) {
        toUpdate.push({
          email: row.email,
          before: { code: existing.code, name: existing.name, team: existingTeamName || "-" },
          after: { code: row.codigo, name: row.nome, team: row.equipe }
        });
      } else {
        unchanged += 1;
      }
    }

    const csvEmailSet = new Set(validRows.map((row) => row.email));
    const toRemove =
      mode === "replace"
        ? existingContacts
            .filter((contact) => !csvEmailSet.has(contact.email))
            .map((contact) => ({
              code: contact.code,
              name: contact.name,
              email: contact.email,
              team: contact.teamId ? (teamNameById.get(contact.teamId) ?? "-") : "-"
            }))
        : [];

    return {
      validRows,
      existingTeams,
      existingContacts,
      preview: {
        mode,
        totalRows: rows.length,
        valid: errors.length === 0,
        errors,
        newTeams: [...newTeamsSet.values()],
        toAdd,
        toUpdate,
        unchanged,
        toRemove
      }
    };
  }
}
