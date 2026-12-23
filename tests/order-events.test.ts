import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { orders } from "@/db/schema";
import { addToCart } from "@/lib/commerce/cart";
import { orderEvents } from "@/lib/commerce/order-events";
import { placeOrder, previewOrder } from "@/lib/commerce/orders";
import { newUser, setupCatalogue } from "./helpers";

let catalogue: Awaited<ReturnType<typeof setupCatalogue>>;

beforeAll(async () => {
  catalogue = await setupCatalogue();
});

async function placedOrder() {
  const user = await newUser();
  const dish = catalogue.findDish((d) => d.price < 500);
  await addToCart(getDb(), user.id, { dish_id: dish.id, quantity: 1 });
  const { confirmation_id } = await previewOrder(getDb(), user.id);
  const order = await placeOrder(getDb(), user.id, { confirmation_id });
  return { userId: user.id, orderId: order.order_id };
}

const statuses = (text: string) =>
  text
    .split("\n\n")
    .filter((event) => event.startsWith("data: "))
    .map((event) => JSON.parse(event.slice(6)).status);

describe("order events", () => {
  it("pushes each change and ends when the order is finished", async () => {
    const { userId, orderId } = await placedOrder();
    const stream = await orderEvents(getDb(), userId, orderId, { checkEveryMs: 20, streamForMs: 5000 });
    setTimeout(async () => {
      const longAgo = new Date(Date.now() - 24 * 60 * 60_000);
      await getDb().update(orders).set({ placedAt: longAgo }).where(eq(orders.id, orderId));
    }, 100);
    expect(statuses(await new Response(stream).text())).toEqual(["PLACED", "DELIVERED"]);
  });

  it("ends at its time limit, sending an unchanged order once", async () => {
    const { userId, orderId } = await placedOrder();
    const stream = await orderEvents(getDb(), userId, orderId, { checkEveryMs: 20, streamForMs: 100 });
    expect(statuses(await new Response(stream).text())).toEqual(["PLACED"]);
  });

  it("refuses another user's order before streaming", async () => {
    const { orderId } = await placedOrder();
    const stranger = await newUser();
    await expect(orderEvents(getDb(), stranger.id, orderId)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
