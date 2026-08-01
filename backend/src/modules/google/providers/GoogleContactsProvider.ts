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
  contactBelongsToLabel(contact: Contact, labelName: string): Promise<boolean>;
  syncContact(contact: Contact): Promise<GoogleContactSyncResult>;
  updateContact(previousContact: Contact, nextContact: Contact): Promise<GoogleContactSyncResult>;
  deleteContact(contact: Contact): Promise<void>;
  deleteContactStrict(contact: Contact): Promise<void>;
  teamLabelExists(team: Team): Promise<boolean>;
  syncTeamLabel(team: Team): Promise<void>;
  deleteTeamLabel(team: Team): Promise<void>;
  addContactToLabel(contact: Contact, labelName: string): Promise<void>;
  removeContactFromLabel(contact: Contact, labelName: string): Promise<void>;
}
