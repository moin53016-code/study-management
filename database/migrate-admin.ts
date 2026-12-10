import fs from "node:fs";
import path from "node:path";
import { Pool, type PoolClient } from "pg";

const MIGRATION_LOCK_ID = 735190422;

function sanitizeError(error: unknown): string {
  const message =
    error instanceof Error ? error.message : String(error);

  return message.replace(
    /postgres(?:ql)?:\/\/[^\s"'<>]+/gi,
    "[REDACTED_DATABASE_URL]"
  );
}

async function runMigrations(): Promise<void> {
  const connectionString = process.env.ADMIN_DATABASE_URL?.trim();

  if (!connectionString) {
    throw new Error(
      "ADMIN_DATABASE_URL is not configured. Set it in .env.local."
    );
  }

  const databaseUrl = new URL(connectionString);
  if (!process.env.DATABASE_URL) throw new Error("Configure student DATABASE_URL for isolation verification.");
  const studentUrl = new URL(process.env.DATABASE_URL);
  const host = (u:URL) => u.hostname.replace("-pooler.",".");
  if (host(databaseUrl) === host(studentUrl) && databaseUrl.port === studentUrl.port && databaseUrl.pathname === studentUrl.pathname) throw new Error("Admin and student databases must be separate.");

  if (
    databaseUrl.protocol !== "postgresql:" &&
    databaseUrl.protocol !== "postgres:"
  ) {
    throw new Error("Invalid PostgreSQL connection URL.");
  }

  const isLocalDatabase = [
    "localhost",
    "127.0.0.1",
    "[::1]",
  ].includes(databaseUrl.hostname);

  const migrationsDir = path.resolve(
    process.cwd(),
    "database",
    "admin-migrations"
  );

  if (!fs.existsSync(migrationsDir)) {
    throw new Error("Database migrations directory not found.");
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  if (files.length === 0) {
    throw new Error("No SQL migration files found.");
  }

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 10000,
    ssl: isLocalDatabase
      ? undefined
      : { rejectUnauthorized: true },
  });

  let client: PoolClient | undefined;
  let transactionStarted = false;

  const appliedFiles: string[] = [];
  const skippedFiles: string[] = [];

  try {
    console.log("Connecting to admin database...");

    client = await pool.connect();

    const databaseInfo = await client.query<{
      database_name: string;
      postgres_version: string;
    }>(`
      SELECT
        current_database() AS database_name,
        current_setting('server_version') AS postgres_version
    `);

    console.log(
      `Connected to database: ${databaseInfo.rows[0].database_name}`
    );

    console.log(
      `PostgreSQL version: ${databaseInfo.rows[0].postgres_version}`
    );

    // Safety check: admin migrations should never
    // run inside the separate Neon Auth database.
    const authSchema = await client.query<{
      exists: boolean;
    }>(`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.schemata
        WHERE schema_name = 'neon_auth'
      ) AS exists
    `);

    if (authSchema.rows[0]?.exists) {
      throw new Error(
        "Neon Auth schema detected. Refusing to apply application migrations. Verify ADMIN_DATABASE_URL points to the separate admin database."
      );
    }

    const studentTables = await client.query("SELECT to_regclass('public.profiles') AS profiles, to_regclass('public.semesters') AS semesters");
    if (studentTables.rows[0]?.profiles || studentTables.rows[0]?.semesters) throw new Error("Student tables detected; refusing admin migration.");
    await client.query("BEGIN");
    transactionStarted = true;

    // All migrations and their tracking entries execute
    // within the same database transaction.
    await client.query(
      "SELECT pg_advisory_xact_lock($1::bigint)",
      [MIGRATION_LOCK_ID]
    );

    await client.query(
      "SET LOCAL search_path TO public"
    );

    await client.query(`
      CREATE TABLE IF NOT EXISTS public._migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    for (const file of files) {
      const check = await client.query(
        `
          SELECT 1
          FROM public._migrations
          WHERE filename = $1
        `,
        [file]
      );

      if ((check.rowCount ?? 0) > 0) {
        skippedFiles.push(file);

        console.log(
          `Skipping already applied migration: ${file}`
        );

        continue;
      }

      const migrationPath = path.join(
        migrationsDir,
        file
      );

      const sql = fs
        .readFileSync(migrationPath, "utf8")
        .trim();

      if (!sql) {
        throw new Error(
          `Migration file is empty: ${file}`
        );
      }

      console.log(`Applying migration: ${file}...`);

      await client.query(sql.replace(/^BEGIN;\s*/i, "").replace(/\s*COMMIT;$/i, ""));

      await client.query(
        `
          INSERT INTO public._migrations (filename)
          VALUES ($1)
        `,
        [file]
      );

      appliedFiles.push(file);
    }

    await client.query("COMMIT");
    transactionStarted = false;

    for (const file of appliedFiles) {
      console.log(`Applied successfully: ${file}`);
    }

    console.log("");
    console.log("========================================");
    console.log("Database migrations completed.");
    console.log(`Applied: ${appliedFiles.length}`);
    console.log(`Skipped: ${skippedFiles.length}`);
    console.log("========================================");
  } catch (error) {
    if (client && transactionStarted) {
      try {
        await client.query("ROLLBACK");
        console.error("Migration transaction rolled back.");
      } catch {
        console.error("Unable to roll back transaction.");
      }
    }

    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
}

runMigrations().catch((error: unknown) => {
  console.error(
    `Migration failed: ${sanitizeError(error)}`
  );

  process.exitCode = 1;
});