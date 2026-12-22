import { getDb } from "@/db/client";
import { migrateDb } from "@/db/migrate";
import { seedCatalogue } from "@/db/seed";
import { dishes, restaurants } from "@/db/schema";
import { userIdForToken } from "@/lib/auth";
import { createEvalUser, dietProfileSchema } from "@/lib/users";

export async function setupCatalogue() {
  await migrateDb();
  await seedCatalogue(getDb());
  const [allRestaurants, allDishes] = [
    await getDb().select().from(restaurants),
    await getDb().select().from(dishes).orderBy(dishes.id),
  ];
  const restaurant = (id: string) => allRestaurants.find((r) => r.id === id)!;

  /** The first dish matching a condition, by default from an open Bengaluru restaurant. */
  function findDish(
    where: (d: (typeof allDishes)[number]) => boolean,
    { city = "Bengaluru", open = true } = {},
  ) {
    const found = allDishes.find(
      (d) => restaurant(d.restaurantId).city === city && restaurant(d.restaurantId).isOpen === open && where(d),
    );
    if (!found) throw new Error("No such dish in the dataset");
    return found;
  }

  return { allRestaurants, allDishes, restaurant, findDish };
}

export async function newUser(profile: Record<string, unknown> = {}) {
  const input = dietProfileSchema.parse({ diet: "nonveg", allergens: [], city: "Bengaluru", ...profile });
  const token = await createEvalUser(getDb(), input);
  return { token, id: (await userIdForToken(getDb(), token, "api"))! };
}
