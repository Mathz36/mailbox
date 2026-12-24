import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app.js";
import { closeSqliteDatabase } from "../src/database/SqliteDatabase.js";
import { resetLoginRateLimit } from "../src/modules/auth/services/AuthService.js";

describe("HTTP API integration (SQLite)", () => {
  let server: Server;
  let baseUrl: string;
  let tempDataDir: string;
  const savedEnv: Record<string, string | undefined> = {};

  before(async () => {
    for (const key of [
      "MAILBOX_DATA_DIR",
      "AUTH_USERNAME",
      "AUTH_PASSWORD",
      "AUTH_SESSION_SECRET",
      "AUTH_COOKIE_SECURE",
      "WORKSPACE_SYNC_DELAY_MS"
    ]) {
      savedEnv[key] = process.env[key];
    }

    tempDataDir = await mkdtemp(join(tmpdir(), "mailbox-api-test-"));
    process.env.MAILBOX_DATA_DIR = tempDataDir;
    process.env.AUTH_USERNAME = "admin";
    process.env.AUTH_PASSWORD = "test-password-123";
    process.env.AUTH_SESSION_SECRET = "super-secret-for-tests";
    process.env.AUTH_COOKIE_SECURE = "false";
    process.env.WORKSPACE_SYNC_DELAY_MS = "0";
    resetLoginRateLimit();

    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    closeSqliteDatabase();
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetLoginRateLimit();
    await rm(tempDataDir, { recursive: true, force: true });
  });

  it("exposes health and OpenAPI docs publicly with defensive HTTP headers", async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("x-powered-by"), null);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("x-frame-options"), "DENY");
    assert.equal(health.headers.get("referrer-policy"), "same-origin");
    assert.deepEqual(await health.json(), { status: "ok" });

    const spec = await fetch(`${baseUrl}/api/docs/openapi.yaml`);
    assert.equal(spec.status, 200);
    assert.match(await spec.text(), /openapi: 3\.0\.3/);
  });

  it("authenticates, previews and imports CSV, checks team deletion, exports 4-column CSV, and lists sync jobs", async () => {
    const unauth = await fetch(`${baseUrl}/api/contacts`);
    assert.equal(unauth.status, 401);

    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "test-password-123" })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];

    const teamRes = await fetch(`${baseUrl}/api/teams`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name: "Comercial" })
    });
    assert.equal(teamRes.status, 201);
    const team = (await teamRes.json()) as { id: string };

    const previewRes = await fetch(`${baseUrl}/api/imports/contacts-csv/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        mode: "merge",
        csv: "codigo,nome,email,equipe\n101,Joao Silva,joao@dominio.com.br,Comercial"
      })
    });
    assert.equal(previewRes.status, 200);
    const preview = (await previewRes.json()) as { valid: boolean; toAdd: unknown[] };
    assert.equal(preview.valid, true);
    assert.equal(preview.toAdd.length, 1);

    const importRes = await fetch(`${baseUrl}/api/imports/contacts-csv`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        mode: "merge",
        csv: "codigo,nome,email,equipe\n101,Joao Silva,joao@dominio.com.br,Comercial"
      })
    });
    assert.equal(importRes.status, 201);

    const pendingRes = await fetch(`${baseUrl}/api/contacts?sync=pending`, { headers: { Cookie: cookie } });
    assert.equal(pendingRes.status, 200);
    const pending = (await pendingRes.json()) as Array<{ id: string }>;
    assert.equal(pending.length, 1);

    // Check team deletion lists local contact
    const delCheckRes = await fetch(`${baseUrl}/api/teams/${team.id}/deletion-check`, {
      headers: { Cookie: cookie }
    });
    assert.equal(delCheckRes.status, 200);
    const delCheck = (await delCheckRes.json()) as { hasMembers: boolean; localContacts: unknown[] };
    assert.equal(delCheck.hasMembers, true);
    assert.equal(delCheck.localContacts.length, 1);

    // Export CSV has 4 columns (no status)
    const exportRes = await fetch(`${baseUrl}/api/contacts/export/csv`, { headers: { Cookie: cookie } });
    assert.equal(exportRes.status, 200);
    const exportedCsv = await exportRes.text();
    assert.equal(exportedCsv.split("\n")[0], "codigo,nome,email,equipe");
    assert.match(exportedCsv, /101,Joao Silva,joao@dominio\.com\.br,Comercial/);

    // Sync jobs list endpoint works
    const jobsRes = await fetch(`${baseUrl}/api/sync/jobs`, { headers: { Cookie: cookie } });
    assert.equal(jobsRes.status, 200);

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST" });
    assert.equal(logoutRes.status, 204);
  });

  it("rate limits excessive failed login attempts", async () => {
    resetLoginRateLimit();
    for (let i = 0; i < 10; i += 1) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "admin", password: "bad" })
      });
      assert.equal(res.status, 401);
    }

    const blocked = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "test-password-123" })
    });
    assert.equal(blocked.status, 429);
    resetLoginRateLimit();
  });
});
