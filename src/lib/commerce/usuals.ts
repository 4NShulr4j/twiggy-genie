/**
 * What this user tends to order, worked out from their own past orders. Only orders
 * they could place again right now are returned: every dish still passes their diet
 * and allergies, and the restaurant is open and in their city.
 */
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "../../db/client";
import { dishes, orders, restaurants } from "../../db/schema";
import { assertOrderable } from "./cart";
import { loadEater } from "./catalogue";

const LOOK_BACK = 30;
const SHOWN = 3;

export type Usual = {
  restaurant: string;
  items: { dish_id: string; name: string; quantity: number }[];
  total: number;
  times_ordered: number;
};

export async function usualOrders(db: Db, userId: string): Promise<Usual[]> {
  const past = await db
    .select({ restaurantId: orders.restaurantId, lines: orders.lines })
    .from(orders)
    .where(and(eq(orders.userId, userId), ne(orders.status, "CANCELLED")))
    .orderBy(desc(orders.placedAt))
    .limit(LOOK_BACK);
  if (past.length === 0) return [];

  // The same dishes in the same quantities are one habit. Newest first, so ties stay recent.
  const habits = new Map<string, { order: (typeof past)[number]; times: number }>();
  for (const order of past) {
    const key = order.lines.map((l) => `${l.dishId}x${l.quantity}`).sort().join();
    const habit = habits.get(key);
    if (habit) habit.times += 1;
    else habits.set(key, { order, times: 1 });
  }

  const me = await loadEater(db, userId);
  const rows = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(inArray(dishes.id, past.flatMap((o) => o.lines.map((l) => l.dishId))));
  const byId = new Map(rows.map((row) => [row.dish.id, row]));

  const usuals: Usual[] = [];
  for (const { order, times } of [...habits.values()].sort((a, b) => b.times - a.times)) {
    try {
      const lines = order.lines.map((line) => {
        const { dish, restaurant } = byId.get(line.dishId)!;
        assertOrderable(me, dish, restaurant);
        return { dish, restaurant, quantity: line.quantity };
      });
      usuals.push({
        restaurant: lines[0]!.restaurant.name,
        items: lines.map((l) => ({ dish_id: l.dish.id, name: l.dish.name, quantity: l.quantity })),
        total: lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0),
        times_ordered: times,
      });
    } catch {
      continue; // no longer orderable for this user
    }
    if (usuals.length === SHOWN) break;
  }
  return usuals;
}
