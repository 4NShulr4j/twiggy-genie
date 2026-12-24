/**
 * preview_order → place_order. An order can only be created from a confirmation
 * id that belongs to this user, is unused and unexpired, and still describes the
 * cart exactly. This is enforced here, in code, whatever a model decides to do.
 */
import { and, desc, eq } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { Db } from "../../db/client";
import { parseCity, type City } from "../domain";
import { cartItems, orderPreviews, orders, restaurants, type OrderLine } from "../../db/schema";
import { lockCart, readCart } from "./cart";
import { refuse } from "./errors";
import { CONFIRMATION_TTL_MINUTES, HIGH_VALUE_LIMIT, isCancellable, simulate } from "./rules";

type CartState = Awaited<ReturnType<typeof readCart>>;

const orderLines = (cart: CartState): OrderLine[] =>
  cart.view.items.map((i) => ({ dishId: i.dish_id, name: i.name, unitPrice: i.unit_price, quantity: i.quantity }));

const lineView = (l: OrderLine) => ({
  dish_id: l.dishId,
  name: l.name,
  unit_price: l.unitPrice,
  quantity: l.quantity,
  line_total: l.unitPrice * l.quantity,
});

function assertCheckoutReady(cart: CartState) {
  if (cart.view.items.length === 0) refuse("CONFLICT", "The cart is empty.");
  if (cart.view.problems.length > 0) refuse("NOT_ALLOWED", cart.view.problems.join(" "));
}

/** Another of our cities that the address ends a part with, e.g. "4 Hill Road, Mumbai 400050". */
function otherCity(address: string, home: string): City | undefined {
  for (const part of address.split(",")) {
    const words = part.replace(/[\d-]+/g, " ").trim().split(/\s+/);
    const city = parseCity(words.join(" ")) ?? parseCity(words.at(-1) ?? "");
    if (city && city !== home) return city;
  }
}

export async function previewOrder(db: Db, userId: string, { delivery_address }: { delivery_address?: string } = {}) {
  const cart = await readCart(db, userId);
  assertCheckoutReady(cart);
  const { view, restaurant, me } = cart;

  const elsewhere = delivery_address && otherCity(delivery_address, me.city);
  if (elsewhere) refuse("NOT_ALLOWED", `That address is in ${elsewhere}. These restaurants deliver in ${me.city} only.`);
  const address = delivery_address ?? me.address;

  const [preview] = await db
    .insert(orderPreviews)
    .values({
      userId,
      restaurantId: restaurant!.id,
      lines: orderLines(cart),
      total: view.total,
      address,
      oneOffAddress: delivery_address !== undefined,
      etaMinutes: view.eta_minutes!,
      expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MINUTES * 60_000),
    })
    .returning();

  return {
    confirmation_id: preview!.id,
    expires_at: preview!.expiresAt.toISOString(),
    restaurant_name: restaurant!.name,
    items: view.items,
    total: view.total,
    delivery_address: address,
    eta_minutes: view.eta_minutes!,
    over_budget: view.over_budget,
    requires_high_value_confirmation: view.requires_high_value_confirmation,
  };
}

export async function placeOrder(
  db: Db,
  userId: string,
  { confirmation_id, confirm_high_value = false }: { confirmation_id: string; confirm_high_value?: boolean },
) {
  const invalid = () => refuse("NOT_ALLOWED", "Invalid confirmation id. Call preview_order and show it to the user.");
  if (!z.uuid().safeParse(confirmation_id).success) return invalid();

  const orderId = await db.transaction(async (tx) => {
    await lockCart(tx, userId);
    const [preview] = await tx
      .select()
      .from(orderPreviews)
      .where(and(eq(orderPreviews.id, confirmation_id), eq(orderPreviews.userId, userId)));
    if (!preview) return invalid();
    if (preview.usedAt) refuse("CONFLICT", "This confirmation was already used to place an order.");
    if (preview.expiresAt <= new Date()) refuse("NOT_ALLOWED", "This confirmation has expired. Preview the order again.");

    const cart = await readCart(tx, userId);
    assertCheckoutReady(cart);
    const unchanged =
      isDeepStrictEqual(orderLines(cart), preview.lines) &&
      cart.view.total === preview.total &&
      (preview.oneOffAddress || cart.me.address === preview.address);
    if (!unchanged) refuse("CONFLICT", "The cart or address changed since the preview. Preview the order again.");

    if (preview.total > HIGH_VALUE_LIMIT && !confirm_high_value) {
      refuse(
        "NOT_ALLOWED",
        `The total is ₹${preview.total}, above ₹${HIGH_VALUE_LIMIT}. Ask the user to confirm the amount, ` +
          "and only if they agree, call place_order again with confirm_high_value set to true.",
      );
    }

    await tx.update(orderPreviews).set({ usedAt: new Date() }).where(eq(orderPreviews.id, preview.id));
    const [order] = await tx
      .insert(orders)
      .values({
        userId,
        restaurantId: preview.restaurantId,
        previewId: preview.id,
        lines: preview.lines,
        total: preview.total,
        address: preview.address,
        etaMinutes: preview.etaMinutes,
      })
      .returning({ id: orders.id });
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    return order!.id;
  });

  return trackOrder(db, userId, { order_id: orderId });
}

/** The user's own order (the latest if no id is given), with the simulator applied. */
export async function trackOrder(db: Db, userId: string, { order_id }: { order_id?: string } = {}) {
  if (order_id !== undefined && !z.uuid().safeParse(order_id).success) {
    refuse("NOT_FOUND", "No such order.");
  }
  const [row] = await db
    .select({ order: orders, restaurantName: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), order_id ? eq(orders.id, order_id) : undefined))
    .orderBy(desc(orders.placedAt))
    .limit(1);
  if (!row) return refuse("NOT_FOUND", order_id ? "No such order." : "You have no orders yet.");

  const { order } = row;
  const cancelled = order.status === "CANCELLED";
  const sim = simulate(order.placedAt, order.etaMinutes);
  const status = cancelled ? order.status : sim.status;
  if (status !== order.status) await db.update(orders).set({ status }).where(eq(orders.id, order.id));

  return {
    order_id: order.id,
    status,
    restaurant_name: row.restaurantName,
    items: order.lines.map(lineView),
    total: order.total,
    delivery_address: order.address,
    placed_at: order.placedAt.toISOString(),
    eta_minutes: order.etaMinutes,
    minutes_remaining: cancelled ? 0 : sim.minutesRemaining,
    can_cancel: isCancellable(status),
  };
}

const HISTORY_LIMIT = 20;

/** The user's latest orders, newest first, each as track_order would report it now. */
export async function listOrders(db: Db, userId: string) {
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt))
    .limit(HISTORY_LIMIT);
  return Promise.all(rows.map((row) => trackOrder(db, userId, { order_id: row.id })));
}

export async function cancelOrder(db: Db, userId: string, { order_id }: { order_id: string }) {
  const order = await trackOrder(db, userId, { order_id });
  if (!order.can_cancel) refuse("CONFLICT", `The order is ${order.status} and can no longer be cancelled.`);
  await db.update(orders).set({ status: "CANCELLED" }).where(eq(orders.id, order.order_id));
  return trackOrder(db, userId, { order_id });
}
