import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type {
  DbClient,
  DbQueryable,
} from "@/lib/db/client";

export async function createTestPgDb(): Promise<{
  db: DbClient;
  close: () => Promise<void>;
}> {
  const pg = new PGlite();

  try {
    const migrationsDir = path.resolve(
      process.cwd(),
      "database",
      "migrations"
    );

    const files = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    if (files.length === 0) {
      throw new Error("No test database migrations found.");
    }

    for (const file of files) {
      const migrationPath = path.join(
        migrationsDir,
        file
      );

      const sql = fs
        .readFileSync(migrationPath, "utf8")
        .trim();

      if (!sql) {
        throw new Error(
          `Empty test migration: ${file}`
        );
      }

      await pg.exec(sql);
    }
  } catch (error) {
    await pg.close();
    throw error;
  }

  const db: DbClient = {
    async query<
      T extends Record<string, unknown> =
        Record<string, unknown>,
    >(
      text: string,
      params: unknown[] = []
    ) {
      const res = await pg.query<T>(text, params);

      return {
        rows: res.rows,
        rowCount:
          res.affectedRows ?? res.rows.length,
      };
    },

    async transaction<T>(
      fn: (tx: DbQueryable) => Promise<T>
    ): Promise<T> {
      return pg.transaction(async (txClient) => {
        const tx: DbQueryable = {
          query: async <
            R extends Record<string, unknown> =
              Record<string, unknown>,
          >(
            text: string,
            params: unknown[] = []
          ) => {
            const res = await txClient.query<R>(
              text,
              params
            );

            return {
              rows: res.rows,
              rowCount:
                res.affectedRows ??
                res.rows.length,
            };
          },
        };

        return fn(tx);
      });
    },
  };

  return {
    db,

    close: async () => {
      await pg.close();
    },
  };
}