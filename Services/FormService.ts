import { getDatabasePool } from "../Database/database.ts";
import type { Form } from "../Types/FormTypes.ts";

const formProjection = `
  "FormId" AS "formId",
  "FormName" AS "formName",
  "Status" AS "status"
`;

export class DuplicateFormNameError extends Error {
  constructor() {
    super("A form with this name already exists");
    this.name = "DuplicateFormNameError";
  }
}

export interface PaginatedForms {
  items: Form[];
  total: number;
  page: number;
  pageSize: number;
}

function isDuplicateFormNameError(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "23505" &&
    "constraint" in error &&
    error.constraint === "Form_FormName_Unique"
  );
}

export async function getForms(): Promise<Form[]> {
  const result = await getDatabasePool().query<Form>(`
    SELECT
      ${formProjection}
    FROM "Form"
    ORDER BY "FormId"
  `);

  return result.rows;
}

export async function getPaginatedForms(
  page: number,
  pageSize: number,
  search?: string,
): Promise<PaginatedForms> {
  const searchPattern = search?.trim()
    ? `%${search.trim()}%`
    : null;
  const offset = (page - 1) * pageSize;
  const pool = getDatabasePool();
  const [formsResult, totalResult] = await Promise.all([
    pool.query<Form>(
      `
        SELECT
          ${formProjection}
        FROM "Form"
        WHERE ($1::text IS NULL OR "FormName" ILIKE $1)
        ORDER BY "FormId"
        LIMIT $2 OFFSET $3
      `,
      [searchPattern, pageSize, offset],
    ),
    pool.query<{ total: string }>(
      `
        SELECT COUNT(*)::text AS "total"
        FROM "Form"
        WHERE ($1::text IS NULL OR "FormName" ILIKE $1)
      `,
      [searchPattern],
    ),
  ]);

  const totalText = totalResult.rows[0]?.total;
  const total = Number(totalText);
  if (totalText === undefined || !Number.isSafeInteger(total) || total < 0) {
    throw new Error("Form count query did not return a valid total");
  }

  return { items: formsResult.rows, total, page, pageSize };
}

export async function getFormById(formId: number): Promise<Form | null> {
  const result = await getDatabasePool().query<Form>(
    `
      SELECT
        ${formProjection}
      FROM "Form"
      WHERE "FormId" = $1
    `,
    [formId],
  );

  return result.rows[0] ?? null;
}

export async function createForm(
  formName: string,
  formStatus = "Pending",
): Promise<Form> {
  try {
    const result = await getDatabasePool().query<Form>(
      `
        INSERT INTO "Form" ("FormName", "Status")
        VALUES ($1, $2)
        RETURNING ${formProjection}
      `,
      [formName, formStatus],
    );

    const createdForm = result.rows[0];
    if (!createdForm) {
      throw new Error("Form insert did not return a created record");
    }

    return createdForm;
  } catch (error) {
    if (isDuplicateFormNameError(error)) {
      throw new DuplicateFormNameError();
    }

    throw error;
  }
}

export async function updateForm(
  formId: number,
  formName: string,
  formStatus: string,
): Promise<Form | null> {
  try {
    const result = await getDatabasePool().query<Form>(
      `
        UPDATE "Form"
        SET "FormName" = $2, "Status" = $3
        WHERE "FormId" = $1
          AND LOWER(COALESCE("Status", '')) NOT IN ('approved', 'rejected')
        RETURNING ${formProjection}
      `,
      [formId, formName, formStatus],
    );

    return result.rows[0] ?? null;
  } catch (error) {
    if (isDuplicateFormNameError(error)) {
      throw new DuplicateFormNameError();
    }

    throw error;
  }
}

export async function deleteForm(formId: number): Promise<boolean> {
  const result = await getDatabasePool().query(
    `
      DELETE FROM "Form"
      WHERE "FormId" = $1
    `,
    [formId],
  );

  if (result.rowCount === null) {
    throw new Error("Form delete did not return an affected row count");
  }

  return result.rowCount > 0;
}
