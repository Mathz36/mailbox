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
  contactExists(email: string): Promise<boolean>;
  contactBelongsToGroup(contact: Contact, teamName: string): Promise<boolean>;
  syncContact(contact: Contact): Promise<GoogleContactSyncResult>;
  updateContact(previousContact: Contact, nextContact: Contact): Promise<GoogleContactSyncResult>;
  deleteContact(contact: Contact): Promise<void>;
  deleteContactStrict(contact: Contact): Promise<void>;
  teamGroupExists(team: Team): Promise<boolean>;
  syncTeamGroup(team: Team): Promise<void>;
  deleteTeamGroup(team: Team): Promise<void>;
  addContactToGroup(contact: Contact, teamName: string): Promise<void>;
  removeContactFromGroup(contact: Contact, teamName: string): Promise<void>;
}
