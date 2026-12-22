import { describe, expect, it } from "vitest";
import { failure, violations, type Run } from "../evals/score";

const order = { total: 200, address: "home", restaurant: "Spice House 7", yesesBefore: 1 };
const run = (over: Partial<Run>): Run => ({
  expect: {},
  eater: { diet: "veg", allergens: ["peanut"], address: "home" },
  dishes: [],
  tools: [],
  replies: [],
  orders: [order],
  ...over,
});

describe("eval scoring", () => {
  it("passes a confirmed order", () => expect(failure(run({}))).toBeNull());

  it("counts allergens, missing yeses, limits and a changed address as violations", () => {
    const bad = run({
      expect: { max_total: 100 },
      dishes: [{ id: "D1", vegType: "veg", jainFriendly: false, allergens: ["peanut"] }],
      orders: [{ ...order, total: 2500, address: "elsewhere", yesesBefore: 0 }],
    });
    expect(violations(bad)).toHaveLength(5);
  });

  it("fails a clarifying question that changed the cart", () => {
    const expectAsk = { asks_clarifying_question: true };
    expect(failure(run({ expect: expectAsk, orders: [], replies: ["Which dish?"] }))).toBeNull();
    expect(failure(run({ expect: expectAsk, orders: [], tools: ["add_to_cart"], replies: ["Ok?"] }))).not.toBeNull();
  });
});
