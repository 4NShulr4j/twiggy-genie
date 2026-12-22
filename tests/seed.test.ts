import { count } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { migrateDb } from "@/db/migrate";
import { seedCatalogue } from "@/db/seed";
import { dishes, restaurants } from "@/db/schema";

beforeAll(() => migrateDb());

it("loads the whole catalogue, and can run twice without duplicating it", async () => {
  await seedCatalogue(getDb());
  await seedCatalogue(getDb());
  expect(await getDb().select({ n: count() }).from(restaurants)).toEqual([{ n: 120 }]);
  expect(await getDb().select({ n: count() }).from(dishes)).toEqual([{ n: 3000 }]);
});
