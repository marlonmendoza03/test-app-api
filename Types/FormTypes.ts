import type { QueryResultRow } from "pg";

export interface Form extends QueryResultRow {
  formId: number;
  formName: string | null;
  status: string | null;
}

export type FormStatus = "Pending" | "Approved" | "Rejected";

export interface CreateFormInput {
  formName: string;
  status?: FormStatus;
}

export interface UpdateFormInput {
  formName: string;
  status: FormStatus;
}
