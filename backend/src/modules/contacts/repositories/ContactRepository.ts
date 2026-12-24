import type { DatabaseSync } from "node:sqlite";
import { getSqliteDatabase, runInTransaction } from "../../../database/SqliteDatabase.js";
import { Contact } from "../entities/Contact.js";

type ContactRow = {
  id: string;
  code: string;
  name: string;
  display_name: string;
  email: string;
  team_id: string | null;
  google_resource_name: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
};

function toEntity(row: ContactRow): Contact {
  return new Contact({
    id: row.id,
    code: row.code,
    name: row.name,
    displayName: row.display_name,
    email: row.email,
    teamId: row.team_id ?? undefined,
    googleResourceName: row.google_resource_name ?? undefined,
    lastSyncedAt: row.last_synced_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
}

export class ContactRepository {
  private readonly dbPath?: string;

  constructor(dbPath?: string) {
    this.dbPath = dbPath;
  }

  private db(): DatabaseSync {
    return getSqliteDatabase(this.dbPath);
  }

  async findAll(): Promise<Contact[]> {
    const rows = this.db()
      .prepare("SELECT * FROM contacts ORDER BY created_at DESC, code ASC")
      .all() as ContactRow[];
    return rows.map(toEntity);
  }

  async findById(id: string): Promise<Contact | undefined> {
    const row = this.db().prepare("SELECT * FROM contacts WHERE id = ?").get(id) as ContactRow | undefined;
    return row ? toEntity(row) : undefined;
  }

  async findByCode(code: string): Promise<Contact | undefined> {
    const row = this.db()
      .prepare("SELECT * FROM contacts WHERE code = ?")
      .get(code.trim()) as ContactRow | undefined;
    return row ? toEntity(row) : undefined;
  }

  async findByEmail(email: string): Promise<Contact | undefined> {
    const row = this.db()
      .prepare("SELECT * FROM contacts WHERE email = ?")
      .get(email.trim().toLowerCase()) as ContactRow | undefined;
    return row ? toEntity(row) : undefined;
  }

  async findByTeamId(teamId: string): Promise<Contact[]> {
    const rows = this.db()
      .prepare("SELECT * FROM contacts WHERE team_id = ? ORDER BY code ASC, name ASC")
      .all(teamId) as ContactRow[];
    return rows.map(toEntity);
  }

  async save(contact: Contact): Promise<Contact> {
    this.db()
      .prepare(`
        INSERT INTO contacts
          (id, code, name, display_name, email, team_id, google_resource_name, last_synced_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        contact.id,
        contact.code,
        contact.name,
        contact.displayName,
        contact.email,
        contact.teamId ?? null,
        contact.googleResourceName ?? null,
        contact.lastSyncedAt ?? null,
        contact.createdAt,
        contact.updatedAt
      );
    return contact;
  }

  async replaceAll(contacts: Contact[]): Promise<Contact[]> {
    const db = this.db();
    runInTransaction(db, () => {
      db.exec("DELETE FROM contacts");
      const insert = db.prepare(`
        INSERT INTO contacts
          (id, code, name, display_name, email, team_id, google_resource_name, last_synced_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const contact of contacts) {
        insert.run(
          contact.id,
          contact.code,
          contact.name,
          contact.displayName,
          contact.email,
          contact.teamId ?? null,
          contact.googleResourceName ?? null,
          contact.lastSyncedAt ?? null,
          contact.createdAt,
          contact.updatedAt
        );
      }
    });
    return contacts;
  }

  async update(contact: Contact): Promise<Contact> {
    this.db()
      .prepare(`
        UPDATE contacts
        SET code = ?, name = ?, display_name = ?, email = ?, team_id = ?,
            google_resource_name = ?, last_synced_at = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        contact.code,
        contact.name,
        contact.displayName,
        contact.email,
        contact.teamId ?? null,
        contact.googleResourceName ?? null,
        contact.lastSyncedAt ?? null,
        contact.updatedAt,
        contact.id
      );
    return contact;
  }

  async reassignTeam(fromTeamId: string, toTeamId: string): Promise<number> {
    const now = new Date().toISOString();
    const result = this.db()
      .prepare("UPDATE contacts SET team_id = ?, updated_at = ? WHERE team_id = ?")
      .run(toTeamId, now, fromTeamId);
    return Number(result.changes);
  }

  async delete(id: string): Promise<void> {
    this.db().prepare("DELETE FROM contacts WHERE id = ?").run(id);
  }
}
