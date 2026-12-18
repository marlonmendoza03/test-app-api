import type { QueryResultRow } from "pg";

export interface User extends QueryResultRow {
  userId: number;
  userName: string | null;
}
