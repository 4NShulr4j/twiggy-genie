import { closeDb, getDb } from "../src/db/client";
import { seedCatalogue } from "../src/db/seed";
import { registerUser, signupSchema } from "../src/lib/users";

const counts = await seedCatalogue(getDb());

// A public demo account for trying the live app. Skipped if it already exists.
await registerUser(
  getDb(),
  signupSchema.parse({
    name: "Demo",
    email: "demo@twiggy.test",
    password: "twiggy-demo-1234",
    address: "12 MG Road, Bengaluru",
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
  }),
);

await closeDb();
console.log(`Seeded ${counts.restaurants} restaurants, ${counts.dishes} dishes and the demo user.`);
