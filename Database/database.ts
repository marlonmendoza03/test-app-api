import { readFile } from "node:fs/promises";
import { Pool } from "pg";

const schemaFiles = [
  new URL("../Schema/User.sql", import.meta.url),
  new URL("../Schema/Auth.sql", import.meta.url),
  new URL("../Schema/Form.sql", import.meta.url),
  new URL("../Schema/seed.sql", import.meta.url),
];

let pool: Pool | undefined;

function getSupabaseConnectionString(connectionString: string): string {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_URL must be a valid Supabase PostgreSQL connection string");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres or postgresql protocol");
  }

  const sslMode = url.searchParams.get("sslmode")?.toLowerCase();
  if (sslMode && !["require", "verify-ca", "verify-full"].includes(sslMode)) {
    throw new Error("DATABASE_URL must use an SSL-required mode for Supabase PostgreSQL");
  }

  if (!sslMode) {
    url.searchParams.set("sslmode", "require");
  } else {
    url.searchParams.set("sslmode", sslMode);
  }

  return url.toString();
}

export function getDatabasePool(): Pool {
  if (!pool) {
    throw new Error("PostgreSQL database has not been initialized");
  }

  return pool;
}

export async function initializeDatabase(): Promise<void> {
  const configuredUrl = process.env.DATABASE_URL;
  if (!configuredUrl) {
    throw new Error("DATABASE_URL must be set to initialize Supabase PostgreSQL");
  }

  if (!pool) {
    pool = new Pool({
      connectionString: getSupabaseConnectionString(configuredUrl),
    });
  }

  const schemas = await Promise.all(
    schemaFiles.map((schemaFile) => readFile(schemaFile, "utf8")),
  );
  const client = await pool.connect();

  try {
    for (const schema of schemas) {
      await client.query(schema);
    }
  } finally {
    client.release();
  }
}

export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}
