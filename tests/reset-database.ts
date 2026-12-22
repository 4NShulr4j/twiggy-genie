import pg from "pg";

// Before each test file, empty the real Postgres (in-memory databases start empty).
const url = process.env.DATABASE_URL;
if (url) {
  // This drops everything, so refuse to touch a database that is not clearly for tests.
  if (!new URL(url).pathname.endsWith("_test")) throw new Error("TEST_DATABASE_URL must name a *_test database");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query("DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await client.end();
}
