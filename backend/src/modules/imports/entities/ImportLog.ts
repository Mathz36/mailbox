import { generateId } from "../../../shared/utils/generateId.js";

export type ImportError = {
  line: number;
  reason: string;
};

export type ImportLogProps = {
  id?: string;
  totalRows: number;
  imported: number;
  errors: ImportError[];
  createdAt?: string;
};

export class ImportLog {
  id: string;
  totalRows: number;
  imported: number;
  errors: ImportError[];
  createdAt: string;

  constructor(props: ImportLogProps) {
    this.id = props.id ?? generateId();
    this.totalRows = props.totalRows;
    this.imported = props.imported;
    this.errors = props.errors;
    this.createdAt = props.createdAt ?? new Date().toISOString();
  }
}
