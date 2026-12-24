import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { profiles } from "@/db/schema";
import { addToCart } from "@/lib/commerce/cart";
import { cancelOrder, placeOrder, previewOrder } from "@/lib/commerce/orders";
import { usualOrders } from "@/lib/commerce/usuals";
import { newUser, setupCatalogue } from "./helpers";

let data: Awaited<ReturnType<typeof setupCatalogue>>;
beforeAll(async () => {
  data = await setupCatalogue();
});

async function order(userId: string, dishId: string) {
  await addToCart(getDb(), userId, { dish_id: dishId, quantity: 1 });
  const { confirmation_id } = await previewOrder(getDb(), userId);
  return placeOrder(getDb(), userId, { confirmation_id });
}

const twoDishes = () => {
  const often = data.findDish((d) => d.price < 500 && d.vegType === "veg");
  const once = data.findDish((d) => d.price < 500 && d.id !== often.id);
  return { often, once };
};

describe("usual orders", () => {
  it("puts the most frequent order first, counting only the user's own", async () => {
    const { id } = await newUser();
    const { often, once } = twoDishes();
    await order(id, often.id);
    await order(id, often.id);
    await order(id, once.id);
    const usuals = await usualOrders(getDb(), id);
    expect(usuals.map((u) => [u.items[0]!.dish_id, u.times_ordered])).toEqual([[often.id, 2], [once.id, 1]]);
    expect(await usualOrders(getDb(), (await newUser()).id)).toEqual([]);
  });

  it("leaves out cancelled orders", async () => {
    const { id } = await newUser();
    const placed = await order(id, twoDishes().often.id);
    await cancelOrder(getDb(), id, { order_id: placed.order_id });
    expect(await usualOrders(getDb(), id)).toEqual([]);
  });

  it("never offers a dish the user can no longer eat", async () => {
    const { id } = await newUser();
    const dish = data.findDish((d) => d.price < 500 && d.allergens.length > 0);
    await order(id, dish.id);
    await getDb().update(profiles).set({ allergens: dish.allergens }).where(eq(profiles.userId, id));
    expect(await usualOrders(getDb(), id)).toEqual([]);
  });
});
