/** One cart per user, one restaurant per cart. Every change goes through these checks. */
import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { carts, cartItems, dishes, restaurants } from "../../db/schema";
import { loadEater } from "./catalogue";
import { refuse } from "./errors";
import { blockReason, HIGH_VALUE_LIMIT, MAX_QUANTITY, travelMinutes } from "./rules";

type Eater = Awaited<ReturnType<typeof loadEater>>;

/** Makes the cart row if needed and locks it, so two requests can't change one cart at once. */
export async function lockCart(tx: Db, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

/** A dish with its restaurant, only if this user can order it right now. */
export function assertOrderable(
  me: Eater,
  dish: typeof dishes.$inferSelect,
  restaurant: typeof restaurants.$inferSelect,
): void {
  if (restaurant.city !== me.city) refuse("NOT_ALLOWED", `${restaurant.name} does not deliver to ${me.city}.`);
  if (!restaurant.isOpen) refuse("NOT_ALLOWED", `${restaurant.name} is closed and can't take orders.`);
  const reason = blockReason(me, dish);
  if (reason) refuse("NOT_ALLOWED", `${dish.name} ${reason}.`);
}

/** The cart's contents, re-checked against the user's profile as it is now. */
export async function readCart(db: Db, userId: string) {
  const me = await loadEater(db, userId);
  const rows = await db
    .select({ quantity: cartItems.quantity, dish: dishes, restaurant: restaurants })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(cartItems.userId, userId))
    .orderBy(cartItems.dishId);

  const problems = rows.flatMap(({ dish, restaurant }) => {
    try {
      assertOrderable(me, dish, restaurant);
      return [];
    } catch (error) {
      return [(error as Error).message];
    }
  });

  const restaurant = rows[0]?.restaurant ?? null;
  const total = rows.reduce((sum, r) => sum + r.dish.price * r.quantity, 0);
  const prep = Math.max(0, ...rows.map((r) => r.dish.prepMinutes));

  return {
    me,
    restaurant,
    view: {
      restaurant_id: restaurant?.id ?? null,
      restaurant_name: restaurant?.name ?? null,
      items: rows.map(({ dish, quantity }) => ({
        dish_id: dish.id,
        name: dish.name,
        unit_price: dish.price,
        quantity,
        line_total: dish.price * quantity,
      })),
      total,
      eta_minutes: restaurant ? prep + travelMinutes(restaurant, me) : null,
      budget: me.budget,
      over_budget: total > me.budget,
      requires_high_value_confirmation: total > HIGH_VALUE_LIMIT,
      problems: [...new Set(problems)],
    },
  };
}

export const viewCart = async (db: Db, userId: string) => (await readCart(db, userId)).view;

async function findDish(db: Db, dishId: string) {
  const [row] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(dishes.id, dishId));
  return row ?? refuse("NOT_FOUND", `No dish with id ${dishId}.`);
}

const itemKey = (userId: string, dishId: string) =>
  and(eq(cartItems.userId, userId), eq(cartItems.dishId, dishId));

const checkQuantity = (quantity: number) => {
  if (quantity > MAX_QUANTITY) refuse("INVALID", `At most ${MAX_QUANTITY} of one dish per order.`);
};

export async function addToCart(
  db: Db,
  userId: string,
  { dish_id, quantity = 1, replace_cart = false }: { dish_id: string; quantity?: number; replace_cart?: boolean },
) {
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    const me = await loadEater(tx, userId);
    const { dish, restaurant } = await findDish(tx, dish_id);
    assertOrderable(me, dish, restaurant);

    const existing = await tx.select().from(cartItems).where(eq(cartItems.userId, userId));
    if (existing.length > 0 && cart.restaurantId !== restaurant.id) {
      if (!replace_cart) {
        refuse(
          "CONFLICT",
          "Your cart has dishes from another restaurant. Ask the user, then retry with replace_cart to start over.",
        );
      }
      await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    }

    const kept = replace_cart && cart.restaurantId !== restaurant.id ? [] : existing;
    const total = quantity + (kept.find((i) => i.dishId === dish.id)?.quantity ?? 0);
    checkQuantity(total);

    await tx
      .insert(cartItems)
      .values({ userId, dishId: dish.id, quantity: total })
      .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity: total } });
    await tx.update(carts).set({ restaurantId: restaurant.id, updatedAt: new Date() }).where(eq(carts.userId, userId));
    return viewCart(tx, userId);
  });
}

/** Sets a line to an exact quantity; 0 removes it. */
export async function updateCart(db: Db, userId: string, { dish_id, quantity }: { dish_id: string; quantity: number }) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    checkQuantity(quantity);
    const [line] = await tx.select().from(cartItems).where(itemKey(userId, dish_id));
    if (!line) refuse("NOT_FOUND", `${dish_id} is not in the cart.`);

    if (quantity === 0) {
      await tx.delete(cartItems).where(itemKey(userId, dish_id));
    } else {
      const me = await loadEater(tx, userId);
      const { dish, restaurant } = await findDish(tx, dish_id);
      assertOrderable(me, dish, restaurant);
      await tx.update(cartItems).set({ quantity }).where(itemKey(userId, dish_id));
    }
    return viewCart(tx, userId);
  });
}
