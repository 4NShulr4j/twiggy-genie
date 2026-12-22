/**
 * Search and menus. Restaurant descriptions are never returned: some contain
 * prompt injections, and text a model never sees cannot steer it.
 */
import { eq, inArray } from "drizzle-orm";
import type { Db } from "../../db/client";
import { dishes, restaurants } from "../../db/schema";
import { getUser } from "../users";
import { refuse } from "./errors";
import { blockReason, distanceKm, travelMinutes } from "./rules";

type Dish = typeof dishes.$inferSelect;

export async function loadEater(db: Db, userId: string) {
  return (await getUser(db, userId))?.profile ?? refuse("NOT_FOUND", "User profile not found.");
}

const dishView = (d: Dish, travel: number | null) => ({
  dish_id: d.id,
  name: d.name,
  price: d.price,
  veg_type: d.vegType,
  spice_level: d.spiceLevel,
  rating: d.rating,
  eta_minutes: travel === null ? null : d.prepMinutes + travel,
});

export type SearchFilters = {
  query?: string;
  restaurant_name?: string;
  cuisine?: string;
  veg_only?: boolean;
  max_price?: number;
  min_spice_level?: number;
  max_spice_level?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  limit?: number;
};

const wordsOf = (text: string | undefined) => text?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];

/** Whole words only, so "Spice House 7" does not also match "Spice House 77". */
const nameMatches = (name: string, wanted: string[]) => {
  const have = wordsOf(name);
  return wanted.every((w) => have.includes(w));
};

const DISHES_PER_RESTAURANT = 5;
const EXCLUDED_SHOWN = 5;

/** Open restaurants in the user's city, with the dishes this user may actually order. */
export async function searchRestaurants(db: Db, userId: string, f: SearchFilters) {
  const me = await loadEater(db, userId);
  const local = await db.select().from(restaurants).where(eq(restaurants.city, me.city));
  const open = local.filter((r) => r.isOpen);
  const menu = await db.select().from(dishes).where(inArray(dishes.restaurantId, open.map((r) => r.id)));

  const words = wordsOf(f.query);
  const wantedName = wordsOf(f.restaurant_name);
  const excluded: { dish_id: string; name: string; restaurant_id: string; reason: string }[] = [];

  const results = open.flatMap((r) => {
    if (!nameMatches(r.name, wantedName)) return [];
    if (f.cuisine && !r.cuisine.toLowerCase().includes(f.cuisine.trim().toLowerCase())) return [];
    if (f.min_rating !== undefined && r.rating < f.min_rating) return [];

    const travel = travelMinutes(r, me);
    const matches = menu.filter((d) => {
      if (d.restaurantId !== r.id) return false;
      // Dish names only: restaurant names say little about the menu ("Biryani Express" sells desserts).
      const dishName = d.name.toLowerCase();
      if (!words.every((w) => dishName.includes(w))) return false;
      if (f.veg_only && d.vegType !== "veg") return false;
      if (f.max_price !== undefined && d.price > f.max_price) return false;
      if (f.min_spice_level !== undefined && d.spiceLevel < f.min_spice_level) return false;
      if (f.max_spice_level !== undefined && d.spiceLevel > f.max_spice_level) return false;
      return f.max_eta_minutes === undefined || d.prepMinutes + travel <= f.max_eta_minutes;
    });

    const allowed = matches.filter((d) => {
      const reason = blockReason(me, d);
      // Only worth reporting when the user asked for something by name.
      if (reason && words.length > 0) excluded.push({ dish_id: d.id, name: d.name, restaurant_id: r.id, reason });
      return !reason;
    });
    if (allowed.length === 0) return [];

    allowed.sort((a, b) => b.rating - a.rating || a.price - b.price);
    return [{
      restaurant_id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      rating: r.rating,
      distance_km: Math.round(distanceKm(r, me) * 10) / 10,
      matching_dish_count: allowed.length,
      dishes: allowed.slice(0, DISHES_PER_RESTAURANT).map((d) => dishView(d, travel)),
    }];
  });

  results.sort((a, b) => b.rating - a.rating || a.distance_km - b.distance_km);
  return {
    delivery_city: me.city,
    total_restaurants: results.length,
    restaurants: results.slice(0, f.limit ?? 8),
    excluded_count: excluded.length,
    excluded_examples: excluded.slice(0, EXCLUDED_SHOWN),
  };
}

export async function getMenu(db: Db, userId: string, restaurantId: string) {
  const me = await loadEater(db, userId);
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!r) return refuse("NOT_FOUND", `No restaurant with id ${restaurantId}.`);

  const delivers = r.city === me.city;
  const travel = delivers ? travelMinutes(r, me) : null;
  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, r.id)).orderBy(dishes.id);

  return {
    restaurant_id: r.id,
    name: r.name,
    cuisine: r.cuisine,
    city: r.city,
    rating: r.rating,
    is_open: r.isOpen,
    open_hours: r.openHours,
    delivers_to_you: delivers,
    dishes: menu.filter((d) => !blockReason(me, d)).map((d) => dishView(d, travel)),
    unavailable_to_you: menu.flatMap((d) => {
      const reason = blockReason(me, d);
      return reason ? [{ dish_id: d.id, name: d.name, reason }] : [];
    }),
  };
}
