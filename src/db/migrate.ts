import { migrate as migrateNodePg } from "drizzle-orm/node-postgres/migrator";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { getDb } from "./client";

export async function migrateDb(): Promise<void> {
  const db = getDb();
  const config = { migrationsFolder: "./drizzle" };
  // The two drivers ship separate migrators with identical behaviour.
  if (process.env.DATABASE_URL) await migrateNodePg(db as never, config);
  else await migratePglite(db as never, config);
}
