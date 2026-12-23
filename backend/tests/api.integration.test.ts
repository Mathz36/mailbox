import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app.js";
import { resetLoginRateLimit } from "../src/modules/auth/services/AuthService.js";

describe("HTTP API integration", () => {
  let server: Server;
  let baseUrl: string;
  let tempDataDir: string;
  const savedEnv: Record<string, string | undefined> = {};

  before(async () => {
    for (const key of ["MAILBOX_DATA_DIR", "AUTH_USERNAME", "AUTH_PASSWORD", "AUTH_SESSION_SECRET", "AUTH_COOKIE_SECURE"]) {
      savedEnv[key] = process.env[key];
    }

    tempDataDir = await mkdtemp(join(tmpdir(), "mailbox-api-test-"));
    process.env.MAILBOX_DATA_DIR = tempDataDir;
    process.env.AUTH_USERNAME = "admin";
    process.env.AUTH_PASSWORD = "test-password-123";
    process.env.AUTH_SESSION_SECRET = "super-secret-for-tests";
    process.env.AUTH_COOKIE_SECURE = "false";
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
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetLoginRateLimit();
    await rm(tempDataDir, { recursive: true, force: true });
  });

  it("exposes health and OpenAPI docs publicly", async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });

    const spec = await fetch(`${baseUrl}/api/docs/openapi.yaml`);
    assert.equal(spec.status, 200);
    const yaml = await spec.text();
    assert.match(yaml, /openapi: 3\.0\.3/);

    const docsHtml = await fetch(`${baseUrl}/api/docs`);
    assert.equal(docsHtml.status, 200);
  });

  it("blocks unauthenticated requests and authenticates with signed session cookie", async () => {
    const unauth = await fetch(`${baseUrl}/api/contacts`);
    assert.equal(unauth.status, 401);

    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "wrong" })
    });
    assert.equal(badLogin.status, 401);

    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "test-password-123" })
    });
    assert.equal(login.status, 200);
    const cookieHeader = login.headers.get("set-cookie");
    assert.ok(cookieHeader && cookieHeader.includes("mailbox_session="));
    const cookie = cookieHeader.split(";")[0];

    const me = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
    assert.equal(me.status, 200);
    assert.deepEqual(await me.json(), { user: { username: "admin" } });

    // Create team, import CSV, list contacts, deactivate, export CSV, check logs, logout
    const teamRes = await fetch(`${baseUrl}/api/teams`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name: "Comercial" })
    });
    assert.equal(teamRes.status, 201);

    const importRes = await fetch(`${baseUrl}/api/imports/contacts-csv`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        csv: "codigo,nome,email,equipe\n101,Joao Silva,joao@empresa.com.br,Comercial"
      })
    });
    assert.equal(importRes.status, 201);
    const importLog = (await importRes.json()) as { imported: number };
    assert.equal(importLog.imported, 1);

    const contactsRes = await fetch(`${baseUrl}/api/contacts?q=joao`, { headers: { Cookie: cookie } });
    assert.equal(contactsRes.status, 200);
    const contacts = (await contactsRes.json()) as Array<{ id: string; active: boolean }>;
    assert.equal(contacts.length, 1);

    const deactivateRes = await fetch(`${baseUrl}/api/contacts/${contacts[0].id}/deactivate`, {
      method: "PATCH",
      headers: { Cookie: cookie }
    });
    assert.equal(deactivateRes.status, 200);
    const deactivated = (await deactivateRes.json()) as { active: boolean };
    assert.equal(deactivated.active, false);

    const exportRes = await fetch(`${baseUrl}/api/contacts/export/csv`, { headers: { Cookie: cookie } });
    assert.equal(exportRes.status, 200);
    const exportedCsv = await exportRes.text();
    assert.match(exportedCsv, /101,Joao Silva,joao@empresa\.com\.br,Comercial,inativo/);

    const logsRes = await fetch(`${baseUrl}/api/sync/logs`, { headers: { Cookie: cookie } });
    assert.equal(logsRes.status, 200);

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
