import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeSqliteDatabase } from "../src/database/SqliteDatabase.js";
import { Contact } from "../src/modules/contacts/entities/Contact.js";
import { ContactRepository } from "../src/modules/contacts/repositories/ContactRepository.js";
import { WorkspaceSettingsRepository } from "../src/modules/settings/repositories/WorkspaceSettingsRepository.js";
import { DatabaseBackupService } from "../src/modules/settings/services/DatabaseBackupService.js";
import { WorkspaceSettingsService } from "../src/modules/settings/services/WorkspaceSettingsService.js";
import { Team } from "../src/modules/teams/entities/Team.js";
import { TeamRepository } from "../src/modules/teams/repositories/TeamRepository.js";
import { decryptSecret, encryptSecret } from "../src/shared/utils/crypto.js";

const FAKE_PEM_KEY = [
  "-----BEGIN PRIVATE KEY-----",
  "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQCtestkeydata==",
  "-----END PRIVATE KEY-----"
].join("\n");

describe("AES-256-GCM crypto, Workspace settings, and SQLite backups", () => {
  let tempDir: string;
  let dbPath: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(async () => {
    for (const key of [
      "AUTH_PASSWORD",
      "AUTH_SESSION_SECRET",
      "GOOGLE_WORKSPACE_DOMAIN",
      "GOOGLE_WORKSPACE_ADMIN_EMAIL",
      "GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL",
      "GOOGLE_WORKSPACE_PRIVATE_KEY",
      "GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64"
    ]) {
      savedEnv[key] = process.env[key];
    }

    process.env.AUTH_PASSWORD = "admin-secret-password";
    process.env.AUTH_SESSION_SECRET = "session-secret-alpha";
    delete process.env.GOOGLE_WORKSPACE_DOMAIN;
    delete process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL;
    delete process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL;
    delete process.env.GOOGLE_WORKSPACE_PRIVATE_KEY;
    delete process.env.GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64;

    tempDir = await mkdtemp(join(tmpdir(), "mailbox-settings-test-"));
    dbPath = join(tempDir, "mailbox.db");
  });

  afterEach(async () => {
    closeSqliteDatabase(dbPath);
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  it("encrypts and decrypts secrets with AES-256-GCM and reports decryption failure if secret changes", () => {
    const encrypted = encryptSecret(FAKE_PEM_KEY);
    assert.ok(encrypted.startsWith("v1:"));
    assert.equal(encrypted.includes("BEGIN PRIVATE KEY"), false);

    const ok = decryptSecret(encrypted);
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.value, FAKE_PEM_KEY);

    process.env.AUTH_SESSION_SECRET = "different-secret-beta";
    const failed = decryptSecret(encrypted);
    assert.equal(failed.ok, false);
  });

  it("requires admin password, stores encrypted settings in SQLite, preserves private key on partial update, and falls back to env on clear", () => {
    const repo = new WorkspaceSettingsRepository(dbPath);
    const service = new WorkspaceSettingsService(repo);

    assert.throws(
      () =>
        service.saveSettings({
          adminPassword: "wrong-password",
          domain: "dominio.com.br",
          adminEmail: "admin@dominio.com.br",
          serviceAccountEmail: "sa@proj.iam.gserviceaccount.com",
          privateKey: FAKE_PEM_KEY,
          syncDelayMs: 1500
        }),
      /Senha administrativa invalida/
    );

    const saved = service.saveSettings({
      adminPassword: "admin-secret-password",
      domain: "dominio.com.br",
      adminEmail: "admin@dominio.com.br",
      serviceAccountEmail: "sa@proj.iam.gserviceaccount.com",
      privateKey: FAKE_PEM_KEY,
      syncDelayMs: 1500
    });

    assert.equal(saved.source, "database");
    assert.equal(saved.configured, true);
    assert.equal(saved.hasPrivateKey, true);
    assert.equal(saved.syncDelayMs, 1500);
    assert.equal("privateKey" in saved, false);

    // Update domain without resending privateKey — must preserve encrypted key
    const updated = service.saveSettings({
      adminPassword: "admin-secret-password",
      domain: "novo.dominio.com.br",
      adminEmail: "admin@novo.dominio.com.br",
      serviceAccountEmail: "sa@proj.iam.gserviceaccount.com",
      syncDelayMs: 2000
    });
    assert.equal(updated.domain, "novo.dominio.com.br");
    assert.equal(updated.hasPrivateKey, true);
    assert.equal(repo.getResolvedConfig().privateKey, FAKE_PEM_KEY);

    // If AUTH_SESSION_SECRET changes, repo marks decryptionFailed gracefully instead of crashing
    process.env.AUTH_SESSION_SECRET = "rotated-secret";
    const rotated = repo.getPublicSettings();
    assert.equal(rotated.decryptionFailed, true);
    assert.equal(rotated.configured, false);
    process.env.AUTH_SESSION_SECRET = "session-secret-alpha";

    // Clear with admin password falls back to none/env
    process.env.GOOGLE_WORKSPACE_DOMAIN = "env.dominio.com.br";
    const cleared = service.clearSettings("admin-secret-password");
    assert.equal(cleared.source, "env");
    assert.equal(cleared.domain, "env.dominio.com.br");
  });

  it("creates consistent VACUUM INTO backups, rejects invalid files, and restores with automatic safety backup", async () => {
    const teamRepo = new TeamRepository(dbPath);
    const contactRepo = new ContactRepository(dbPath);
    const backupService = new DatabaseBackupService(dbPath);

    const team = await teamRepo.save(new Team({ name: "Comercial" }));
    await contactRepo.save(new Contact({ code: "101", name: "Original", email: "orig@externo.com", teamId: team.id }));

    const backup = backupService.createBackup("manual");
    assert.ok(backup.sizeBytes > 0);
    assert.equal(backupService.listBackups().length, 1);

    // Mutate DB after backup
    await contactRepo.save(new Contact({ code: "202", name: "Depois", email: "depois@externo.com", teamId: team.id }));
    assert.equal((await contactRepo.findAll()).length, 2);

    // Reject invalid non-SQLite buffer
    assert.throws(
      () => backupService.restoreFromBuffer(Buffer.from("not a sqlite database at all".repeat(10)), "admin-secret-password"),
      /nao e um banco SQLite valido/
    );

    // Reject wrong admin password
    assert.throws(() => backupService.restoreFromBackupFile(backup.filename, "wrong"), /Senha administrativa invalida/);

    // Restore from saved backup file -> should go back to 1 contact and create a pre-restore safety backup!
    const { safetyBackup } = backupService.restoreFromBackupFile(backup.filename, "admin-secret-password");
    assert.equal(safetyBackup.kind, "pre-restore");
    assert.equal((await contactRepo.findAll()).length, 1);
    assert.equal((await contactRepo.findAll())[0].email, "orig@externo.com");

    // Restore from uploaded buffer (using the pre-restore safety backup!) -> brings back 2 contacts!
    const safetyBuffer = await readFile(backupService.resolveBackupPath(safetyBackup.filename));
    backupService.restoreFromBuffer(safetyBuffer, "admin-secret-password");
    assert.equal((await contactRepo.findAll()).length, 2);
  });
});
