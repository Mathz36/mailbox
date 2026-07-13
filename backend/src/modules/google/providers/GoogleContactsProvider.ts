import type { Contact } from "../../contacts/entities/Contact.js";
import type { Team } from "../../teams/entities/Team.js";

export type GoogleContactSyncResult = {
  resourceName?: string;
};

export type GoogleDirectoryContact = {
  resourceName?: string;
  displayName: string;
  email: string;
};

export interface GoogleContactsProvider {
  listDirectoryContacts(): Promise<GoogleDirectoryContact[]>;
  listTeamMemberEmails(team: Team): Promise<string[]>;
  syncContact(contact: Contact): Promise<GoogleContactSyncResult>;
  deleteContact(contact: Contact): Promise<void>;
  syncTeamLabel(team: Team): Promise<void>;
  addContactToLabel(contact: Contact, labelName: string): Promise<void>;
  removeContactFromLabel(contact: Contact, labelName: string): Promise<void>;
}
