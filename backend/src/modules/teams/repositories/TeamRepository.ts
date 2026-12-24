import type { DatabaseSync } from "node:sqlite";
import { getSqliteDatabase } from "../../../database/SqliteDatabase.js";
import { Team } from "../entities/Team.js";

type TeamRow = {
  id: string;
  name: string;
  slug: string;
  google_group_name: string | null;
  created_at: string;
  updated_at: string;
};

function toEntity(row: TeamRow): Team {
  return new Team({
    id: row.id,
    name: row.name,
    slug: row.slug,
    googleGroupName: row.google_group_name ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
}

export class TeamRepository {
  private readonly dbPath?: string;

  constructor(dbPath?: string) {
    this.dbPath = dbPath;
  }

  private db(): DatabaseSync {
    return getSqliteDatabase(this.dbPath);
  }

  async findAll(): Promise<Team[]> {
    const rows = this.db().prepare("SELECT * FROM teams ORDER BY name ASC").all() as TeamRow[];
    return rows.map(toEntity);
  }

  async findById(id: string): Promise<Team | undefined> {
    const row = this.db().prepare("SELECT * FROM teams WHERE id = ?").get(id) as TeamRow | undefined;
    return row ? toEntity(row) : undefined;
  }

  async findByName(name: string): Promise<Team | undefined> {
    const row = this.db()
      .prepare("SELECT * FROM teams WHERE LOWER(name) = LOWER(?)")
      .get(name.trim()) as TeamRow | undefined;
    return row ? toEntity(row) : undefined;
  }

  async findBySlug(slug: string): Promise<Team | undefined> {
    const row = this.db().prepare("SELECT * FROM teams WHERE slug = ?").get(slug) as TeamRow | undefined;
    return row ? toEntity(row) : undefined;
  }

  async save(team: Team): Promise<Team> {
    this.db()
      .prepare(`
        INSERT INTO teams (id, name, slug, google_group_name, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(team.id, team.name, team.slug, team.googleGroupName ?? null, team.createdAt, team.updatedAt);
    return team;
  }

  async update(team: Team): Promise<Team> {
    this.db()
      .prepare(`
        UPDATE teams
        SET name = ?, slug = ?, google_group_name = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(team.name, team.slug, team.googleGroupName ?? null, team.updatedAt, team.id);
    return team;
  }

  async delete(id: string): Promise<void> {
    this.db().prepare("DELETE FROM teams WHERE id = ?").run(id);
  }
}
