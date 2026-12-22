import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as restCart } from "@/app/api/cart/route";
import { GET, POST } from "@/app/mcp/route";
import { newUser, setupCatalogue } from "./helpers";

let data: Awaited<ReturnType<typeof setupCatalogue>>;
beforeAll(async () => {
  data = await setupCatalogue();
});

/** The official MCP client, wired straight to the route handler instead of a network. */
async function connect(token: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://test/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: async (url, init) => {
        const request = new Request(url, init);
        return request.method === "GET" ? GET(request) : POST(request);
      },
    }),
  );
  return client;
}

describe("MCP server", () => {
  it("refuses callers without a valid token", async () => {
    for (const headers of [{}, { Authorization: "Bearer nope" }] as Record<string, string>[]) {
      const res = await POST(new Request("http://test/mcp", { method: "POST", headers, body: "{}" }));
      expect(res.status).toBe(401);
    }
  });

  it("offers the required tools, each with typed input and output", async () => {
    const client = await connect((await newUser()).token);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining([
      "search_restaurants", "get_menu", "add_to_cart", "view_cart",
      "preview_order", "place_order", "track_order", "cancel_order",
    ]));
    for (const t of tools) expect(t.outputSchema, t.name).toBeDefined();
  });

  it("takes an order from search to tracking", async () => {
    const client = await connect((await newUser({ diet: "veg", allergens: ["peanut"] })).token);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
      return result.structuredContent as any;
    };

    const found = await call("search_restaurants", { max_price: 300, min_spice_level: 3 });
    const [restaurant] = found.restaurants;
    await call("get_menu", { restaurant_id: restaurant.restaurant_id });
    await call("add_to_cart", { dish_id: restaurant.dishes[0].dish_id });
    await call("update_cart", { dish_id: restaurant.dishes[0].dish_id, quantity: 2 });
    await call("view_cart");
    const preview = await call("preview_order");
    const order = await call("place_order", { confirmation_id: preview.confirmation_id });
    expect((await call("track_order")).order_id).toBe(order.order_id);
    expect((await call("cancel_order", { order_id: order.order_id })).status).toBe("CANCELLED");
  });

  it("reports a refusal as a tool error the model can read", async () => {
    const client = await connect((await newUser({ allergens: ["peanut"] })).token);
    const peanut = data.findDish((d) => d.allergens.includes("peanut"));
    const result = await client.callTool({ name: "add_to_cart", arguments: { dish_id: peanut.id } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("NOT_ALLOWED");
  });

  it("shares the same rules and cart with the REST API", async () => {
    const user = await newUser({ diet: "veg" });
    const request = (dishId: string) =>
      new Request("http://test/api/cart", {
        method: "POST",
        headers: { Authorization: `Bearer ${user.token}` },
        body: JSON.stringify({ dish_id: dishId }),
      });
    expect((await restCart(request(data.findDish((d) => d.vegType === "nonveg").id))).status).toBe(403);
    const dish = data.findDish((d) => d.vegType === "veg");
    expect((await restCart(request(dish.id))).status).toBe(200);

    const client = await connect(user.token);
    const cart = await client.callTool({ name: "view_cart", arguments: {} });
    expect((cart.structuredContent as any).items[0].dish_id).toBe(dish.id);
  });
});
