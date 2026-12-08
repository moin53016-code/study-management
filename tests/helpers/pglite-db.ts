import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { DbClient, DbQueryable } from "@/lib/db/client";

export async function createTestPgDb(): Promise<{
  db: DbClient;
  close: () => Promise<void>;
}> {
  const pg = new PGlite();
  const migrationPath = path.resolve(
    process.cwd(),
    "database/migrations/0001_initial_schema.sql"
  );
  const sql = fs.readFileSync(migrationPath, "utf8");
  await pg.exec(sql);

  const db: DbClient = {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params: unknown[] = []
    ) {
      const res = await pg.query<T>(text, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async transaction<T>(fn: (tx: DbQueryable) => Promise<T>): Promise<T> {
      return pg.transaction(async (txClient) => {
        const tx: DbQueryable = {
          query: async <R extends Record<string, unknown> = Record<string, unknown>>(
            text: string,
            params: unknown[] = []
          ) => {
            const res = await txClient.query<R>(text, params);
            return {
              rows: res.rows,
              rowCount: res.affectedRows ?? res.rows.length,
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
