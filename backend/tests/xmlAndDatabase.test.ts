import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { closeSqliteDatabase, getSqliteDatabase, pruneExpiredLogs } from "../src/database/SqliteDatabase.js";
import { ContactRepository } from "../src/modules/contacts/repositories/ContactRepository.js";
import {
  decodeXml,
  extractLinkHref,
  parseSharedContactEntry
} from "../src/modules/google/providers/GoogleWorkspaceSharedContactsProvider.js";
import {
  enqueueWorkspaceOperation,
  withRateLimitRetry
} from "../src/modules/google/services/WorkspaceSyncQueue.js";
import { SyncLog } from "../src/modules/sync/entities/SyncLog.js";
import { SyncLogRepository } from "../src/modules/sync/repositories/SyncLogRepository.js";
import { TeamRepository } from "../src/modules/teams/repositories/TeamRepository.js";

describe("XML helpers", () => {
  it("extracts link href regardless of attribute order", () => {
    const relFirst = '<entry><link rel="edit" type="application/atom+xml" href="https://example.com/edit/1?a=1&amp;b=2" /></entry>';
    const hrefFirst = '<entry><link href="https://example.com/edit/2?a=1&amp;b=2" rel="edit" /></entry>';

    assert.equal(extractLinkHref(relFirst, "edit"), "https://example.com/edit/1?a=1&b=2");
    assert.equal(extractLinkHref(hrefFirst, "edit"), "https://example.com/edit/2?a=1&b=2");
    assert.equal(parseSharedContactEntry(hrefFirst).editUrl, "https://example.com/edit/2?a=1&b=2");
  });

  it("decodes named and numeric XML entities", () => {
    assert.equal(decodeXml("Jo&#227;o &amp; D&#39;Avila &#x27;Test&#x27;"), "João & D'Avila 'Test'");
  });
});

describe("SQLite database, JSON migration, and 90-day log retention", () => {
  it("auto-migrates legacy JSON files into SQLite and prunes logs older than 90 days", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mailbox-sqlite-test-"));
    const dbPath = join(dir, "mailbox.db");

    try {
      const oldDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();
      const recentDate = new Date().toISOString();

      await writeFile(
        join(dir, "teams.json"),
        JSON.stringify([{ id: "t1", name: "Comercial", slug: "comercial", createdAt: recentDate, updatedAt: recentDate }])
      );
      await writeFile(
        join(dir, "contacts.json"),
        JSON.stringify([
          {
            id: "c1",
            code: "101",
            name: "Joao",
            displayName: "101 - Joao",
            email: "joao@dominio.com.br",
            teamId: "t1",
            createdAt: recentDate,
            updatedAt: recentDate
          }
        ])
      );
      await writeFile(
        join(dir, "sync-logs.json"),
        JSON.stringify([
          { id: "old-log", action: "syncContact", status: "success", message: "Antigo", createdAt: oldDate },
          { id: "new-log", action: "syncContact", status: "success", message: "Recente", createdAt: recentDate }
        ])
      );

      const teamRepo = new TeamRepository(dbPath);
      const contactRepo = new ContactRepository(dbPath);
      const syncLogRepo = new SyncLogRepository(dbPath);

      const teams = await teamRepo.findAll();
      const contacts = await contactRepo.findAll();
      const logs = await syncLogRepo.findAll();

      assert.equal(teams.length, 1);
      assert.equal(teams[0].name, "Comercial");
      assert.equal(contacts.length, 1);
      assert.equal(contacts[0].email, "joao@dominio.com.br");
      assert.equal(logs.length, 1);
      assert.equal(logs[0].id, "new-log");

      // Insert an expired log manually and verify prune removes it
      await syncLogRepo.save(
        new SyncLog({ id: "expired-2", action: "syncContact", status: "success", message: "Velho", createdAt: oldDate })
      );
      pruneExpiredLogs(getSqliteDatabase(dbPath), 90);
      assert.equal((await syncLogRepo.findAll()).length, 1);
    } finally {
      closeSqliteDatabase(dbPath);
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("WorkspaceSyncQueue", () => {
  it("retries transient 429 rate-limit errors with backoff and executes queue sequentially", async () => {
    let attempts = 0;
    const result = await withRateLimitRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          const err = new Error("Rate limit exceeded") as Error & { status?: number };
          err.status = 429;
          throw err;
        }
        return "ok";
      },
      { baseDelayMs: 5 }
    );
    assert.equal(result, "ok");
    assert.equal(attempts, 3);

    const order: number[] = [];
    await Promise.all([
      enqueueWorkspaceOperation(async () => {
        await new Promise((r) => setTimeout(r, 20));
        order.push(1);
      }),
      enqueueWorkspaceOperation(async () => {
        order.push(2);
      })
    ]);
    assert.deepEqual(order, [1, 2]);
  });
});
