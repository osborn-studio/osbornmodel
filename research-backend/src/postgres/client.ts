import { Pool, type PoolClient, type PoolConfig } from "pg";

export type PgExecutor = Pick<Pool | PoolClient, "query">;

export interface ResearchPoolOptions {
  connectionString: string;
  max?: number;
  applicationName?: string;
  ca?: string;
}

function needsSsl(connectionString: string): boolean {
  const host = new URL(connectionString).hostname;
  return !["localhost", "127.0.0.1", "::1"].includes(host);
}

/**
 * node-postgres only creates named prepared statements when a query config has a
 * `name`. RM-3B deliberately issues text + values only, which keeps Supavisor
 * transaction mode compatible.
 */
export function createResearchPool(opts: ResearchPoolOptions): Pool {
  const config: PoolConfig = {
    connectionString: opts.connectionString,
    max: Math.max(1, opts.max ?? 6),
    application_name: opts.applicationName ?? "osbornmodel-research-runtime",
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    ssl: needsSsl(opts.connectionString) ? { rejectUnauthorized: true, ca: opts.ca } : false,
  };
  const pool = new Pool(config);
  // node-postgres emits idle-client failures on the Pool itself. Without a
  // listener, a transient pooler restart becomes an uncaught EventEmitter
  // error and terminates the process instead of letting the pool reconnect.
  pool.on("error", (error: Error & { code?: string }) => {
    const code = error.code ? ` code=${error.code}` : "";
    const message = error.message.split("\n", 1)[0]?.replace(/postgres(?:ql)?:\/\/\S+/gi, "[database-url-redacted]");
    console.error(`[postgres] idle client error${code}: ${message ?? "unknown error"}`);
  });
  return pool;
}

export async function withPgTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function isPgUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";
}

export function asEpochMs(value: string | number | bigint | null): number | null {
  if (value === null) return null;
  return Number(value);
}

export function asIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
