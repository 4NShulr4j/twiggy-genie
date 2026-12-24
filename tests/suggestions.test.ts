import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { suggestions } from "@/app/genie/suggestions";

const dish = (id: string, name: string) => ({ dish_id: id, name });
const place = (id: string, name: string, ...dishes: object[]) => ({ restaurant_id: id, name, dishes });

const call = (toolName: string, toolCallId: string, input: object, output: object) => ({
  type: "dynamic-tool",
  toolName,
  toolCallId,
  state: "output-available",
  input,
  output,
});

const search = (id: string, input: object, ...restaurants: object[]) =>
  call("search_restaurants", id, input, { restaurants });

const reply = (...parts: object[]) => ({ id: "a", role: "assistant", parts }) as unknown as UIMessage;
const text = (value: string) => ({ type: "text", text: value });

const names = (message: UIMessage) => suggestions(message)?.result.restaurants.map((r) => r.name);

describe("restaurant cards under a reply", () => {
  const sweets = place("R1", "Sweet Corner 7", dish("D1", "Gulab Jamun"), dish("D2", "Rasmalai (Large)"));
  const snacks = place("R2", "Chaat Hub 1", dish("D3", "Pani Puri"));
  const other = place("R3", "Sweet Corner 73", dish("D4", "Fruit Custard"));

  it("leaves out a later search for anything at all", () => {
    const message = reply(
      search("s1", { cuisine: "Desserts" }, sweets),
      search("s2", { max_price: 300 }, snacks),
    );
    expect(names(message)).toEqual(["Sweet Corner 7"]);
  });

  it("shows nothing when what was asked for isn't there", () => {
    expect(names(reply(search("s1", { query: "sushi" }), search("s2", {}, snacks)))).toBeUndefined();
  });

  it("keeps a search that only had limits, such as spice or price", () => {
    expect(names(reply(search("s1", { max_price: 300 }, snacks)))).toEqual(["Chaat Hub 1"]);
  });

  it("puts the restaurant and dish Genie named first", () => {
    const message = reply(
      search("s1", { cuisine: "Desserts" }, other, sweets),
      text("I'd pick the Rasmalai from Sweet Corner 7."),
    );
    expect(names(message)).toEqual(["Sweet Corner 7", "Sweet Corner 73"]);
    expect(suggestions(message)!.result.restaurants[0]!.dishes[0]!.name).toBe("Rasmalai (Large)");
  });

  it("puts what was added to the cart first, even from an earlier search", () => {
    const message = reply(
      search("s1", { query: "jamun" }, sweets),
      search("s2", { query: "custard" }, other),
      call("add_to_cart", "c", { dish_id: "D1" }, {}),
    );
    expect(names(message)).toEqual(["Sweet Corner 7", "Sweet Corner 73"]);
  });
});
