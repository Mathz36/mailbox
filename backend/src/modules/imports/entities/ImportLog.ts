import { generateId } from "../../../shared/utils/generateId.js";

export type ImportMode = "merge" | "replace";

export type ImportError = {
  line: number;
  reason: string;
};

export type ImportLogProps = {
  id?: string;
  mode?: ImportMode;
  totalRows: number;
  imported: number;
  added?: number;
  updated?: number;
  removed?: number;
  errors: ImportError[];
  createdAt?: string;
};

export class ImportLog {
  id: string;
  mode: ImportMode;
  totalRows: number;
  imported: number;
  added: number;
  updated: number;
  removed: number;
  errors: ImportError[];
  createdAt: string;

  constructor(props: ImportLogProps) {
    this.id = props.id ?? generateId();
    this.mode = props.mode ?? "replace";
    this.totalRows = props.totalRows;
    this.imported = props.imported;
    this.added = props.added ?? 0;
    this.updated = props.updated ?? 0;
    this.removed = props.removed ?? 0;
    this.errors = props.errors;
    this.createdAt = props.createdAt ?? new Date().toISOString();
  }
}
