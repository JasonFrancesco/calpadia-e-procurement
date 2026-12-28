import { Pool } from "pg";

declare global {
  var __calpadiaPgPool: Pool | undefined;
  var __calpadiaPgTablesReady: Promise<void> | undefined;
}

export function isPostgresPersistenceEnabled(): boolean {
  const url = (process.env.DATABASE_URL ?? "").trim();
  return url.startsWith("postgres://") || url.startsWith("postgresql://");
}

export function getPgPool(): Pool {
  if (!globalThis.__calpadiaPgPool) {
    const connectionString = (process.env.DATABASE_URL ?? "").trim();
    const isLocal =
      connectionString.includes("localhost") || connectionString.includes("127.0.0.1");
    globalThis.__calpadiaPgPool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      keepAlive: true,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
    });
  }
  return globalThis.__calpadiaPgPool;
}

export async function ensurePersistenceTables(): Promise<void> {
  if (!globalThis.__calpadiaPgTablesReady) {
    globalThis.__calpadiaPgTablesReady = (async () => {
      const pool = getPgPool();
      const check = await pool.query<{ s: string | null; f: string | null }>(
        `SELECT to_regclass('public.eproc_app_state')::text AS s, to_regclass('public.eproc_stored_files')::text AS f`
      );
      if (check.rows[0]?.s && check.rows[0]?.f) {
        return;
      }
      await pool.query(`
        CREATE TABLE IF NOT EXISTS eproc_app_state (
          id TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS eproc_stored_files (
          stored_file_name TEXT PRIMARY KEY,
          original_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          content BYTEA NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`ALTER TABLE eproc_app_state ENABLE ROW LEVEL SECURITY;`).catch(() => {});
      await pool.query(`ALTER TABLE eproc_stored_files ENABLE ROW LEVEL SECURITY;`).catch(() => {});
    })().catch((err) => {
      globalThis.__calpadiaPgTablesReady = undefined;
      throw err;
    });
  }
  return globalThis.__calpadiaPgTablesReady;
}
