import { closeDb } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";

await migrateDb();
await closeDb();
console.log("Migrations applied.");
