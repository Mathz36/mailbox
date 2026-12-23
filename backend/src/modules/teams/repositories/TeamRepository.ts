import { JsonDatabase } from "../../../database/JsonDatabase.js";
import { getDatabaseFilePath } from "../../../shared/utils/paths.js";
import { Team } from "../entities/Team.js";

export class TeamRepository {
  private readonly database: JsonDatabase<Team[]>;

  constructor(filePath = getDatabaseFilePath("teams.json")) {
    this.database = new JsonDatabase<Team[]>(filePath, []);
  }

  async findAll(): Promise<Team[]> {
    const teams = await this.database.read();
    return teams.map((team) => new Team(team));
  }

  async findById(id: string): Promise<Team | undefined> {
    return (await this.findAll()).find((team) => team.id === id);
  }

  async findByName(name: string): Promise<Team | undefined> {
    return (await this.findAll()).find((team) => team.name.toLowerCase() === name.trim().toLowerCase());
  }

  async findBySlug(slug: string): Promise<Team | undefined> {
    return (await this.findAll()).find((team) => team.slug === slug);
  }

  async save(team: Team): Promise<Team> {
    await this.database.update((teams) => [...teams.map((item) => new Team(item)), team]);
    return team;
  }

  async update(team: Team): Promise<Team> {
    await this.database.update((teams) =>
      teams.map((item) => (item.id === team.id ? team : new Team(item)))
    );
    return team;
  }

  async delete(id: string): Promise<void> {
    await this.database.update((teams) =>
      teams.filter((team) => team.id !== id).map((item) => new Team(item))
    );
  }
}
