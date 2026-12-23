import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCsv, parseCsvWithHeaders } from "../src/shared/utils/csvParser.js";

describe("csvParser", () => {
  it("parses standard comma-separated CSV with UTF-8 BOM and escaped quotes", () => {
    const csv = '\uFEFFcodigo,nome,email,equipe\n101,"Silva, ""Joao""",joao@empresa.com.br,Comercial\n';
    const parsed = parseCsvWithHeaders(csv);

    assert.deepEqual(parsed.headers, ["codigo", "nome", "email", "equipe"]);
    assert.equal(parsed.rows.length, 1);
    assert.deepEqual(parsed.rows[0], {
      codigo: "101",
      nome: 'Silva, "Joao"',
      email: "joao@empresa.com.br",
      equipe: "Comercial"
    });
  });

  it("auto-detects semicolon delimiter used by PT-BR Excel and normalizes accented headers", () => {
    const csv = "Código;Nome;E-mail;Equipe\n101;Maria Souza;maria@empresa.com.br;Financeiro\n";
    const parsed = parseCsvWithHeaders(csv);

    assert.deepEqual(parsed.headers, ["codigo", "nome", "e-mail", "equipe"]);
    assert.equal(parsed.rows[0].codigo, "101");
    assert.equal(parsed.rows[0].nome, "Maria Souza");
    assert.equal(parsed.rows[0].equipe, "Financeiro");
  });

  it("returns empty arrays for empty content", () => {
    assert.deepEqual(parseCsvWithHeaders("   \n  "), { headers: [], rows: [] });
    assert.deepEqual(parseCsv(""), []);
  });
});
