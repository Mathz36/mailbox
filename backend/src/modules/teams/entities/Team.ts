import { generateId } from "../../../shared/utils/generateId.js";
import { slugify } from "../../../shared/utils/slugify.js";

export type TeamProps = {
  id?: string;
  name: string;
  slug?: string;
  active?: boolean;
  /** Nome do grupo no Google Workspace (usado para sincronização de grupos, não labels) */
  googleGroupName?: string;
  createdAt?: string;
  updatedAt?: string;
};

export class Team {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  /** Nome do grupo no Google Workspace (sincronizado com Google Workspace Groups) */
  googleGroupName?: string;
  createdAt: string;
  updatedAt: string;

  constructor(props: TeamProps) {
    const now = new Date().toISOString();

    this.id = props.id ?? generateId();
    this.name = props.name.trim();
    this.slug = slugify(props.name);
    this.active = props.active ?? true;
    this.googleGroupName = props.googleGroupName;
    this.createdAt = props.createdAt ?? now;
    this.updatedAt = props.updatedAt ?? now;
  }

  update(props: Partial<Omit<TeamProps, "id" | "createdAt">>): void {
    if (props.name !== undefined) {
      this.name = props.name.trim();
      this.slug = slugify(this.name);
    }

    if (props.active !== undefined) this.active = props.active;
    if (props.googleGroupName !== undefined) this.googleGroupName = props.googleGroupName;
    this.updatedAt = new Date().toISOString();
  }
}
