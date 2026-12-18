import { getDatabasePool } from "../Database/database.ts";
import type { User } from "../Types/UserTypes.ts";

const userProjection = `
  "UserId" AS "userId",
  "UserName" AS "userName"
`;

interface GoogleLinkedUser extends User {
  googleSubject: string | null;
}

export class GoogleAccountLinkError extends Error {
  constructor() {
    super("This Google account could not be linked to the existing user");
    this.name = "GoogleAccountLinkError";
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "23505"
  );
}

function requireUser(user: User | undefined): User {
  if (!user) {
    throw new Error("Google user operation did not return a user");
  }

  return user;
}

export async function getUserInformation(userId: number): Promise<User | null> {
  const result = await getDatabasePool().query<User>(
    `
      SELECT
        ${userProjection}
      FROM "User"
      WHERE "UserId" = $1
    `,
    [userId],
  );

  return result.rows[0] ?? null;
}

export async function getOrCreateGoogleUser(
  googleSubject: string,
  email: string,
  userName: string,
): Promise<User> {
  const client = await getDatabasePool().connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1)::bigint)",
      [`google:${googleSubject}`],
    );
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1)::bigint)",
      [`email:${email.toLowerCase()}`],
    );

    const bySubject = await client.query<GoogleLinkedUser>(
      `
        SELECT ${userProjection}, "GoogleSubject" AS "googleSubject"
        FROM "User"
        WHERE "GoogleSubject" = $1
        FOR UPDATE
      `,
      [googleSubject],
    );

    if (bySubject.rows[0]) {
      const result = await client.query<User>(
        `
          UPDATE "User"
          SET "Email" = $2, "UserName" = $3
          WHERE "UserId" = $1
          RETURNING ${userProjection}
        `,
        [bySubject.rows[0].userId, email, userName],
      );
      const user = requireUser(result.rows[0]);
      await client.query("COMMIT");
      transactionStarted = false;
      return user;
    }

    const byEmail = await client.query<GoogleLinkedUser>(
      `
        SELECT ${userProjection}, "GoogleSubject" AS "googleSubject"
        FROM "User"
        WHERE LOWER("Email") = LOWER($1)
        FOR UPDATE
      `,
      [email],
    );

    if (byEmail.rows[0]?.googleSubject) {
      throw new GoogleAccountLinkError();
    }

    const result = byEmail.rows[0]
      ? await client.query<User>(
          `
            UPDATE "User"
            SET "GoogleSubject" = $2, "Email" = $3, "UserName" = $4
            WHERE "UserId" = $1
            RETURNING ${userProjection}
          `,
          [byEmail.rows[0].userId, googleSubject, email, userName],
        )
      : await client.query<User>(
          `
            INSERT INTO "User" ("GoogleSubject", "Email", "UserName")
            VALUES ($1, $2, $3)
            RETURNING ${userProjection}
          `,
          [googleSubject, email, userName],
        );

    const user = requireUser(result.rows[0]);
    await client.query("COMMIT");
    transactionStarted = false;
    return user;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          "Google user transaction and rollback both failed",
        );
      }
    }

    if (isUniqueViolation(error)) {
      throw new GoogleAccountLinkError();
    }

    throw error;
  } finally {
    client.release();
  }
}
