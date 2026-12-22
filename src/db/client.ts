import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { mkdirSync } from "node:fs";
import pg from "pg";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

type Connection = { db: Db; close: () => Promise<void> };

// Kept on globalThis so that Next's hot reload does not open a second connection.
const store = globalThis as unknown as { twiggyDb?: Connection };

function connect(): Connection {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    return { db: drizzleNodePg(pool, { schema }), close: () => pool.end() };
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL must be set in production");

  const dir = process.env.PGLITE_DIR ?? ".data/pglite";
  if (!dir.startsWith("memory://")) mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  return { db: drizzlePglite(client, { schema }), close: () => client.close() };
}

export function getDb(): Db {
  store.twiggyDb ??= connect();
  return store.twiggyDb.db;
}

export async function closeDb(): Promise<void> {
  await store.twiggyDb?.close();
  store.twiggyDb = undefined;
}
