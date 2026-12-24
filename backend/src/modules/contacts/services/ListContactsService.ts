import { ContactRepository } from "../repositories/ContactRepository.js";

type Filters = {
  q?: string;
  teamId?: string;
  sync?: "synced" | "pending";
};

export class ListContactsService {
  constructor(private readonly contactRepository = new ContactRepository()) {}

  async execute(filters: Filters = {}) {
    const contacts = await this.contactRepository.findAll();
    const search = filters.q?.trim().toLowerCase();

    return contacts.filter((contact) => {
      const matchesSearch =
        !search ||
        contact.code.toLowerCase().includes(search) ||
        contact.name.toLowerCase().includes(search) ||
        contact.email.toLowerCase().includes(search);

      const matchesTeam = !filters.teamId || contact.teamId === filters.teamId;
      const matchesSync =
        !filters.sync ||
        (filters.sync === "synced" ? Boolean(contact.lastSyncedAt) : !contact.lastSyncedAt);

      return matchesSearch && matchesTeam && matchesSync;
    });
  }
}
