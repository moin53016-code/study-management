import { Pool, type PoolClient } from "pg";

export interface DbQueryable {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount?: number | null }>;
}

export interface DbClient extends DbQueryable {
  transaction<T>(fn: (tx: DbQueryable) => Promise<T>): Promise<T>;
}

let globalPool: Pool | null = null;

export function getPgPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Set your Neon PostgreSQL connection string in .env.local."
    );
  }
  if (!globalPool) {
    globalPool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      ssl: connectionString.includes("localhost")
        ? undefined
        : { rejectUnauthorized: true },
    });
  }
  return globalPool;
}

export function createPoolDbClient(pool: Pool): DbClient {
  return {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ) {
      const res = await pool.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.rowCount };
    },
    async transaction<T>(fn: (tx: DbQueryable) => Promise<T>): Promise<T> {
      const client: PoolClient = await pool.connect();
      try {
        await client.query("BEGIN");
        const tx: DbQueryable = {
          query: async <R extends Record<string, unknown> = Record<string, unknown>>(
            sql: string,
            params: unknown[] = []
          ) => {
            const res = await client.query<R>(sql, params);
            return { rows: res.rows, rowCount: res.rowCount };
          },
        };
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

let defaultDbClient: DbClient | null = null;

export function getDb(): DbClient {
  if (!defaultDbClient) {
    defaultDbClient = createPoolDbClient(getPgPool());
  }
  return defaultDbClient;
}
