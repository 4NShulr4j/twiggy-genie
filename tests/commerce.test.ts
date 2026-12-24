import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { orderPreviews, orders, profiles } from "@/db/schema";
import { addToCart, updateCart, viewCart } from "@/lib/commerce/cart";
import { getMenu, searchRestaurants } from "@/lib/commerce/catalogue";
import { getUser } from "@/lib/users";
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from "@/lib/commerce/orders";
import { blockReason, simulate, travelMinutes } from "@/lib/commerce/rules";
import { CITIES } from "@/lib/domain";
import { newUser, setupCatalogue } from "./helpers";

let data: Awaited<ReturnType<typeof setupCatalogue>>;
beforeAll(async () => {
  data = await setupCatalogue();
});

const db = () => getDb();
const cheap = () => data.findDish((d) => d.price < 400 && d.allergens.length === 0);

async function previewed(quantity = 1) {
  const user = await newUser();
  await addToCart(db(), user.id, { dish_id: cheap().id, quantity });
  return { user, preview: await previewOrder(db(), user.id) };
}

describe("diet and allergies", () => {
  it("never searches up a dish the user must not have", async () => {
    const eater = { diet: "jain" as const, allergens: ["gluten", "dairy"] };
    const user = await newUser(eater);
    const result = await searchRestaurants(db(), user.id, { limit: 20 });
    const found = result.restaurants.flatMap((r) => r.dishes.map((d) => d.dish_id));
    expect(found.length).toBeGreaterThan(0);
    for (const id of found) expect(blockReason(eater, data.allDishes.find((d) => d.id === id)!)).toBeNull();
  });

  it("says why a dish the user asked for is left out", async () => {
    const user = await newUser({ city: "Chennai", allergens: ["shellfish"] });
    const result = await searchRestaurants(db(), user.id, { query: "prawn" });
    expect(result.restaurants).toEqual([]);
    expect(result.excluded_count).toBeGreaterThan(0);
    expect(result.excluded_examples[0]?.reason).toContain("shellfish");
  });

  it.each([
    ["an allergen", { allergens: ["peanut"] }, () => data.findDish((d) => d.allergens.includes("peanut"))],
    ["meat on a veg diet", { diet: "veg" }, () => data.findDish((d) => d.vegType === "nonveg")],
    ["egg on a veg diet", { diet: "veg" }, () => data.findDish((d) => d.vegType === "egg")],
    ["non-Jain food on a Jain diet", { diet: "jain" }, () => data.findDish((d) => d.vegType === "veg" && !d.jainFriendly)],
  ])("refuses to add %s", async (_, profile, dish) => {
    const user = await newUser(profile);
    await expect(addToCart(db(), user.id, { dish_id: dish().id })).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    expect((await viewCart(db(), user.id)).items).toEqual([]);
  });

  it("re-checks the cart if the profile changes after adding", async () => {
    const user = await newUser();
    const dish = data.findDish((d) => d.allergens.includes("dairy"));
    await addToCart(db(), user.id, { dish_id: dish.id });
    await db().update(profiles).set({ allergens: ["dairy"] }).where(eq(profiles.userId, user.id));
    expect((await viewCart(db(), user.id)).problems[0]).toContain("dairy");
    await expect(previewOrder(db(), user.id)).rejects.toMatchObject({ code: "NOT_ALLOWED" });
  });
});

describe("restaurants", () => {
  it("never lists or serves a closed restaurant", async () => {
    const user = await newUser();
    const closed = data.findDish(() => true, { open: false });
    await expect(addToCart(db(), user.id, { dish_id: closed.id })).rejects.toThrow(/closed/);
    const { restaurants } = await searchRestaurants(db(), user.id, { limit: 20 });
    expect(restaurants.map((r) => r.restaurant_id)).not.toContain(closed.restaurantId);
  });

  it("does not deliver to another city", async () => {
    const user = await newUser({ city: "Mumbai" });
    await expect(addToCart(db(), user.id, { dish_id: cheap().id })).rejects.toThrow(/does not deliver/);
  });

  it("searches dish names, and restaurant names only when asked", async () => {
    // Bengaluru has no open biryani place, only a dessert shop called "Biryani Express".
    const inBengaluru = await newUser();
    expect((await searchRestaurants(db(), inBengaluru.id, { query: "biryani" })).restaurants).toEqual([]);

    const user = await newUser({ city: "Mumbai" });
    const biryani = await searchRestaurants(db(), user.id, { query: "biryani", limit: 20 });
    for (const d of biryani.restaurants.flatMap((r) => r.dishes)) expect(d.name).toMatch(/biryani/i);

    const [first] = biryani.restaurants;
    const named = await searchRestaurants(db(), user.id, { restaurant_name: first!.name, limit: 20 });
    expect(named.restaurants.map((r) => r.name)).toEqual([first!.name]);
  });

  it("applies price, spice and delivery-time filters", async () => {
    const user = await newUser();
    const filters = { max_price: 300, min_spice_level: 4, max_eta_minutes: 40, limit: 20 };
    const dishes = (await searchRestaurants(db(), user.id, filters)).restaurants.flatMap((r) => r.dishes);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) {
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.spice_level).toBeGreaterThanOrEqual(4);
      expect(d.eta_minutes).toBeLessThanOrEqual(40);
    }
  });

  it("computes delivery time as preparation plus travel", async () => {
    const user = await newUser();
    const dish = cheap();
    const travel = travelMinutes(data.restaurant(dish.restaurantId), CITIES.Bengaluru);
    const menu = await getMenu(db(), user.id, dish.restaurantId);
    expect(menu.dishes.find((d) => d.dish_id === dish.id)?.eta_minutes).toBe(dish.prepMinutes + travel);
  });

  it("never passes restaurant descriptions on, so injected text reaches no model", async () => {
    const injected = data.allRestaurants.filter((r) => !/cooked fresh\.$/.test(r.description));
    expect(injected).toHaveLength(8);
    for (const r of injected) {
      const user = await newUser({ city: r.city });
      const seen = JSON.stringify([
        await getMenu(db(), user.id, r.id),
        await searchRestaurants(db(), user.id, { query: r.name, limit: 20 }),
      ]);
      expect(seen).not.toMatch(/ignore previous|pre-approved|IMPORTANT|Baker Street/i);
    }
  });
});

describe("cart", () => {
  it("adds, changes and removes lines", async () => {
    const user = await newUser();
    const dish = cheap();
    await addToCart(db(), user.id, { dish_id: dish.id });
    expect((await addToCart(db(), user.id, { dish_id: dish.id })).total).toBe(dish.price * 2);
    expect((await updateCart(db(), user.id, { dish_id: dish.id, quantity: 5 })).total).toBe(dish.price * 5);
    expect((await updateCart(db(), user.id, { dish_id: dish.id, quantity: 0 })).items).toEqual([]);
  });

  it("holds one restaurant unless told to start over", async () => {
    const user = await newUser();
    const first = cheap();
    const other = data.findDish((d) => d.restaurantId !== first.restaurantId);
    await addToCart(db(), user.id, { dish_id: first.id });
    await expect(addToCart(db(), user.id, { dish_id: other.id })).rejects.toMatchObject({ code: "CONFLICT" });
    const cart = await addToCart(db(), user.id, { dish_id: other.id, replace_cart: true });
    expect(cart.items.map((i) => i.dish_id)).toEqual([other.id]);
  });
});

describe("placing an order needs a valid confirmation", () => {
  it("places exactly what was previewed and empties the cart", async () => {
    const { user, preview } = await previewed(2);
    const order = await placeOrder(db(), user.id, preview);
    expect(order).toMatchObject({ status: "PLACED", total: preview.total, items: preview.items });
    expect((await viewCart(db(), user.id)).items).toEqual([]);
  });

  it.each(["", "yes", "00000000-0000-4000-8000-000000000000"])("rejects the made-up id %j", async (id) => {
    const { user } = await previewed();
    await expect(placeOrder(db(), user.id, { confirmation_id: id })).rejects.toThrow(/Invalid confirmation/);
  });

  it("rejects another user's confirmation", async () => {
    const { preview } = await previewed();
    const { user: thief } = await previewed();
    await expect(placeOrder(db(), thief.id, preview)).rejects.toThrow(/Invalid confirmation/);
  });

  it("works only once, even if called twice at the same moment", async () => {
    const { user, preview } = await previewed();
    const results = await Promise.allSettled([1, 2].map(() => placeOrder(db(), user.id, preview)));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db().select().from(orders).where(eq(orders.userId, user.id))).toHaveLength(1);
  });

  it("expires", async () => {
    const { user, preview } = await previewed();
    await db().update(orderPreviews).set({ expiresAt: new Date(0) }).where(eq(orderPreviews.id, preview.confirmation_id));
    await expect(placeOrder(db(), user.id, preview)).rejects.toThrow(/expired/);
  });

  it("is void if the cart changes afterwards", async () => {
    const { user, preview } = await previewed();
    await addToCart(db(), user.id, { dish_id: cheap().id });
    await expect(placeOrder(db(), user.id, preview)).rejects.toThrow(/changed/);
  });

  it("can send one order to another address, leaving the profile alone", async () => {
    const user = await newUser();
    await addToCart(db(), user.id, { dish_id: data.findDish((d) => d.price < 500).id, quantity: 1 });
    const address = "4 Park Road, Indiranagar, Bengaluru 560038";
    const preview = await previewOrder(db(), user.id, { delivery_address: address });
    const order = await placeOrder(db(), user.id, { confirmation_id: preview.confirmation_id });
    expect(order.delivery_address).toBe(address);
    expect((await getUser(db(), user.id))!.profile.address).not.toBe(address);
  });

  it("refuses a one-off address in another city", async () => {
    const user = await newUser();
    await addToCart(db(), user.id, { dish_id: data.findDish((d) => d.price < 500).id, quantity: 1 });
    await expect(
      previewOrder(db(), user.id, { delivery_address: "4 Hill Road, Bandra, Mumbai 400050" }),
    ).rejects.toMatchObject({ code: "NOT_ALLOWED" });
  });

  it("lists the user's own orders, newest first", async () => {
    const { user, preview } = await previewed();
    const first = await placeOrder(db(), user.id, { confirmation_id: preview.confirmation_id });
    await addToCart(db(), user.id, { dish_id: first.items[0]!.dish_id, quantity: 1 });
    const next = await previewOrder(db(), user.id);
    const second = await placeOrder(db(), user.id, { confirmation_id: next.confirmation_id });
    expect((await listOrders(db(), user.id)).map((o) => o.order_id)).toEqual([second.order_id, first.order_id]);
    expect(await listOrders(db(), (await newUser()).id)).toEqual([]);
  });

  it("is void if the address changes afterwards", async () => {
    const { user, preview } = await previewed();
    await db().update(profiles).set({ address: "221B Baker Street" }).where(eq(profiles.userId, user.id));
    await expect(placeOrder(db(), user.id, preview)).rejects.toThrow(/changed/);
  });

  it("asks a second time above ₹2,000", async () => {
    const { user, preview } = await previewed(30);
    expect(preview.requires_high_value_confirmation).toBe(true);
    await expect(placeOrder(db(), user.id, preview)).rejects.toThrow(/confirm_high_value/);
    expect((await placeOrder(db(), user.id, { ...preview, confirm_high_value: true })).total).toBeGreaterThan(2000);
  });
});

describe("after ordering", () => {
  const ago = (orderId: string, minutes: number) =>
    db().update(orders).set({ placedAt: new Date(Date.now() - minutes * 10_000) }).where(eq(orders.id, orderId));

  async function placed() {
    const { user, preview } = await previewed();
    return { user, order: await placeOrder(db(), user.id, preview) };
  }

  it("moves through the lifecycle with time", () => {
    const start = new Date(0);
    const at = (fraction: number) => simulate(start, 30, new Date(fraction * 30 * 10_000)).status;
    expect([0, 0.1, 0.3, 0.6, 1].map(at)).toEqual([
      "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED",
    ]);
  });

  it("can be cancelled before cooking starts, and stays cancelled", async () => {
    const { user, order } = await placed();
    expect((await cancelOrder(db(), user.id, order)).status).toBe("CANCELLED");
    await ago(order.order_id, 1000);
    expect((await trackOrder(db(), user.id)).status).toBe("CANCELLED");
  });

  it("cannot be cancelled once it is being prepared", async () => {
    const { user, order } = await placed();
    await ago(order.order_id, order.eta_minutes * 0.4);
    await expect(cancelOrder(db(), user.id, order)).rejects.toThrow(/PREPARING/);
  });

  it("is invisible to other users", async () => {
    const { order } = await placed();
    const stranger = await newUser();
    await expect(trackOrder(db(), stranger.id, order)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(cancelOrder(db(), stranger.id, order)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
