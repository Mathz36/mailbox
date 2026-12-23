import { JsonDatabase } from "../../../database/JsonDatabase.js";
import { getDatabaseFilePath } from "../../../shared/utils/paths.js";
import { Contact } from "../entities/Contact.js";

export class ContactRepository {
  private readonly database: JsonDatabase<Contact[]>;

  constructor(filePath = getDatabaseFilePath("contacts.json")) {
    this.database = new JsonDatabase<Contact[]>(filePath, []);
  }

  async findAll(): Promise<Contact[]> {
    const contacts = await this.database.read();
    return contacts.map((contact) => new Contact(contact));
  }

  async findById(id: string): Promise<Contact | undefined> {
    return (await this.findAll()).find((contact) => contact.id === id);
  }

  async findByCode(code: string): Promise<Contact | undefined> {
    return (await this.findAll()).find((contact) => contact.code === code.trim());
  }

  async findByEmail(email: string): Promise<Contact | undefined> {
    return (await this.findAll()).find((contact) => contact.email === email.trim().toLowerCase());
  }

  async save(contact: Contact): Promise<Contact> {
    await this.database.update((contacts) => [...contacts.map((item) => new Contact(item)), contact]);
    return contact;
  }

  async replaceAll(contacts: Contact[]): Promise<Contact[]> {
    await this.database.write(contacts);
    return contacts;
  }

  async update(contact: Contact): Promise<Contact> {
    await this.database.update((contacts) =>
      contacts.map((item) => (item.id === contact.id ? contact : new Contact(item)))
    );
    return contact;
  }

  async delete(id: string): Promise<void> {
    await this.database.update((contacts) =>
      contacts.filter((contact) => contact.id !== id).map((item) => new Contact(item))
    );
  }
}
