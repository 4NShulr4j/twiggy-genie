import { sql } from "drizzle-orm";
import { z } from "zod";
import dishesJson from "../../data/dishes.json";
import restaurantsJson from "../../data/restaurants.json";
import { ALLERGENS, VEG_TYPES } from "../lib/domain";
import type { Db } from "./client";
import { dishes, restaurants } from "./schema";

// Validate the files before loading them: a misspelt allergen would slip past every guardrail.
const restaurantRow = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.int(),
});

const dishRow = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.int().min(0).max(5),
  allergens: z.array(z.enum(ALLERGENS)),
  price: z.int().positive(),
  prep_minutes: z.int().positive(),
  rating: z.number(),
});

/** Replaces a column with the incoming value when a row already exists. */
const excluded = (column: string) => sql.raw(`excluded.${column}`);

/** Safe to run again: existing rows are updated, never duplicated. */
export async function seedCatalogue(db: Db): Promise<{ restaurants: number; dishes: number }> {
  const restaurantRows = z.array(restaurantRow).parse(restaurantsJson);
  const dishRows = z.array(dishRow).parse(dishesJson);

  await db
    .insert(restaurants)
    .values(
      restaurantRows.map(({ open_hours, is_open, price_band, ...r }) => ({
        ...r,
        openHours: open_hours,
        isOpen: is_open,
        priceBand: price_band,
      })),
    )
    .onConflictDoUpdate({
      target: restaurants.id,
      set: {
        name: excluded("name"),
        city: excluded("city"),
        cuisine: excluded("cuisine"),
        description: excluded("description"),
        lat: excluded("lat"),
        lng: excluded("lng"),
        rating: excluded("rating"),
        openHours: excluded("open_hours"),
        isOpen: excluded("is_open"),
        priceBand: excluded("price_band"),
      },
    });

  const BATCH = 500;
  for (let i = 0; i < dishRows.length; i += BATCH) {
    await db
      .insert(dishes)
      .values(
        dishRows.slice(i, i + BATCH).map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        })),
      )
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: excluded("restaurant_id"),
          name: excluded("name"),
          vegType: excluded("veg_type"),
          jainFriendly: excluded("jain_friendly"),
          spiceLevel: excluded("spice_level"),
          allergens: excluded("allergens"),
          price: excluded("price"),
          prepMinutes: excluded("prep_minutes"),
          rating: excluded("rating"),
        },
      });
  }

  return { restaurants: restaurantRows.length, dishes: dishRows.length };
}
