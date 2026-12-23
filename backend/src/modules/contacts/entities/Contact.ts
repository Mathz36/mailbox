import { generateId } from "../../../shared/utils/generateId.js";

export type ContactProps = {
  id?: string;
  code: string;
  name: string;
  displayName?: string;
  email: string;
  teamId?: string;
  active?: boolean;
  googleResourceName?: string;
  lastSyncedAt?: string;
  createdAt?: string;
  updatedAt?: string;
};

export class Contact {
  id: string;
  code: string;
  name: string;
  displayName: string;
  email: string;
  teamId?: string;
  active: boolean;
  googleResourceName?: string;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;

  constructor(props: ContactProps) {
    const now = new Date().toISOString();

    this.id = props.id ?? generateId();
    this.code = props.code.trim();
    this.name = props.name.trim();
    this.displayName = Contact.makeDisplayName(this.code, this.name);
    this.email = props.email.trim().toLowerCase();
    this.teamId = props.teamId;
    this.active = props.active ?? true;
    this.googleResourceName = props.googleResourceName;
    this.lastSyncedAt = props.lastSyncedAt;
    this.createdAt = props.createdAt ?? now;
    this.updatedAt = props.updatedAt ?? now;
  }

  static makeDisplayName(code: string, name: string): string {
    return `${code.trim()} - ${name.trim()}`;
  }

  update(props: Partial<Omit<ContactProps, "id" | "createdAt">>): void {
    if (props.code !== undefined) this.code = props.code.trim();
    if (props.name !== undefined) this.name = props.name.trim();
    if (props.email !== undefined) this.email = props.email.trim().toLowerCase();
    if (props.teamId !== undefined) this.teamId = props.teamId;
    if (props.active !== undefined) this.active = props.active;
    if (props.googleResourceName !== undefined) this.googleResourceName = props.googleResourceName;
    if (props.lastSyncedAt !== undefined) this.lastSyncedAt = props.lastSyncedAt;

    this.displayName = Contact.makeDisplayName(this.code, this.name);
    this.updatedAt = new Date().toISOString();
  }
}
