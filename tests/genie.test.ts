import type { LanguageModelV4GenerateResult } from "@ai-sdk/provider";
import type { UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { createGenie, guardOrdering } from "@/lib/genie/agent";
import { agreedToCancel, isYes, isYesToCancel, yesCount } from "@/lib/genie/confirm";
import { parseHistory } from "@/lib/genie/history";
import { connectTools } from "@/lib/genie/mcp-tools";
import { proposeProfileChange } from "@/lib/genie/profile-change";
import { changeProfile, getUser, profileChangeSchema } from "@/lib/users";
import { newUser, setupCatalogue } from "./helpers";

let data: Awaited<ReturnType<typeof setupCatalogue>>;
beforeAll(async () => {
  data = await setupCatalogue();
});

const say = (role: "user" | "assistant", text: string): UIMessage => ({
  id: crypto.randomUUID(),
  role,
  parts: [{ type: "text", text }],
});

const previewed = (confirmationId: string, total = 300): UIMessage => ({
  id: crypto.randomUUID(),
  role: "assistant",
  parts: [{
    type: "dynamic-tool",
    toolName: "preview_order",
    toolCallId: "preview",
    state: "output-available",
    input: {},
    output: { confirmation_id: confirmationId, total },
  }],
});

/** A user with a previewed cart, and a way to call place_order as the model would. */
async function ready(quantity = 1) {
  const { id } = await newUser();
  const mcp = await connectTools(id);
  const call = async (history: UIMessage[], name: string, input: object) =>
    (await guardOrdering(mcp.tools, history)[name]!.execute!(input, {
      toolCallId: "t",
      messages: [],
      context: {},
    })) as Record<string, any>;

  const dish = data.findDish((d) => d.price >= 100);
  await call([], "add_to_cart", { dish_id: dish.id, quantity });
  const preview = await call([], "preview_order", {});
  return { id, mcp, call, confirmationId: preview.confirmation_id as string, total: preview.total as number };
}

describe("isYes", () => {
  it("accepts agreement", () => {
    for (const text of ["yes", "Yes, please!", "ok place the order", "go ahead", "haan ji", "confirm 👍"]) {
      expect(isYes(text), text).toBe(true);
    }
  });

  it("accepts agreement in Hindi and Hinglish", () => {
    for (const text of ["haan", "haanji", "ha bhai", "haan kar do", "kardo", "order karo", "mangwa do", "हाँ", "जी हां", "हाँ कर दो", "हाँ मंगवा दीजिए"]) {
      expect(isYes(text), text).toBe(true);
    }
  });

  it("rejects a Hindi or Hinglish no, change or question", () => {
    for (const text of ["nahi", "mat karo", "haan lekin do kar do", "cancel kar do", "ek aur add kar do", "theek hai", "नहीं", "हाँ पर दो कर दो", "मत करो"]) {
      expect(isYes(text), text).toBe(false);
    }
  });

  it("rejects everything else", () => {
    for (const text of ["no", "ok", "yes but make it two", "don't place it", "not yet", "yes?? no", "what is the ETA", ""]) {
      expect(isYes(text), text).toBe(false);
    }
  });
});

describe("yesCount", () => {
  const history = [say("user", "biryani"), previewed("a")];

  it("counts only replies given after the latest preview", () => {
    expect(yesCount([say("user", "yes"), previewed("a")], "a")).toBe(0);
    expect(yesCount([...history, say("user", "yes")], "a")).toBe(1);
    expect(yesCount([...history, previewed("b"), say("user", "yes")], "a")).toBe(0);
  });

  it("keeps a yes when the same order is previewed again, but not when it changed", () => {
    const again = (total: number) => [...history, say("user", "yes"), previewed("b", total), say("user", "yes")];
    expect(yesCount(again(300), "b")).toBe(2);
    expect(yesCount(again(600), "b")).toBe(1);
  });

  it("starts again after any other reply", () => {
    expect(yesCount([...history, say("user", "yes"), say("user", "wait"), say("user", "yes")], "a")).toBe(1);
  });
});

describe("cancelling", () => {
  const tried = (orderId: string): UIMessage => ({
    id: crypto.randomUUID(),
    role: "assistant",
    parts: [{
      type: "dynamic-tool",
      toolName: "cancel_order",
      toolCallId: "cancel",
      state: "output-available",
      input: { order_id: orderId },
      output: { error: "NOT_ALLOWED" },
    }],
  });

  it("reads agreement, and not a refusal, as a yes to cancelling", () => {
    for (const text of ["yes", "yes, cancel it", "cancel my order", "haan cancel kar do", "हाँ कैंसल कर दो"]) {
      expect(isYesToCancel(text), text).toBe(true);
    }
    for (const text of ["no", "don't cancel", "cancel mat karo", "nahi, cancel nahi", "where is it"]) {
      expect(isYesToCancel(text), text).toBe(false);
    }
  });

  it("needs a yes given after being asked about that order", () => {
    expect(agreedToCancel([say("user", "cancel my order")], "a")).toBe(false);
    expect(agreedToCancel([tried("a"), say("user", "yes")], "a")).toBe(true);
    expect(agreedToCancel([tried("b"), say("user", "yes")], "a")).toBe(false);
    expect(agreedToCancel([tried("a"), say("user", "no")], "a")).toBe(false);
    expect(agreedToCancel([tried("a"), say("user", "hi"), say("assistant", "Hi"), say("user", "yes")], "a")).toBe(false);
  });

  it("does not cancel on the first call", async () => {
    const { call, confirmationId, mcp } = await ready();
    const order = await call([previewed(confirmationId), say("user", "yes")], "place_order", { confirmation_id: confirmationId });
    const first = await call([say("user", "cancel it")], "cancel_order", { order_id: order.order_id });
    expect(first.error).toContain("not agreed to cancel");
    const second = await call([tried(order.order_id), say("user", "yes, cancel it")], "cancel_order", { order_id: order.order_id });
    expect(second.status).toBe("CANCELLED");
    await mcp.close();
  });
});

describe("Genie ordering", () => {
  it("does not place an order the user has not agreed to", async () => {
    const { call, confirmationId, mcp } = await ready();
    for (const history of [[], [previewed(confirmationId), say("user", "no, cancel that")]]) {
      const result = await call(history, "place_order", { confirmation_id: confirmationId });
      expect(result.error).toContain("has not said yes");
    }
    expect((await call([], "track_order", {})).error).toContain("no orders");
    await mcp.close();
  });

  it("places it after a yes", async () => {
    const { call, confirmationId, mcp } = await ready();
    const history = [previewed(confirmationId), say("user", "yes")];
    expect((await call(history, "place_order", { confirmation_id: confirmationId })).status).toBe("PLACED");
    await mcp.close();
  });

  it("needs a second yes above ₹2,000, even if the model claims to have one", async () => {
    const { call, confirmationId, total, mcp } = await ready(30);
    expect(total).toBeGreaterThan(2000);
    const input = { confirmation_id: confirmationId, confirm_high_value: true };
    const once = [previewed(confirmationId), say("user", "yes")];
    expect((await call(once, "place_order", input)).error).toContain("needs one more yes");

    const twice = [...once, say("assistant", "It is above ₹2,000. Sure?"), say("user", "yes")];
    expect((await call(twice, "place_order", input)).status).toBe("PLACED");
    await mcp.close();
  });

  it("stops a model that previews and places in the same turn", async () => {
    const { id } = await newUser();
    const mcp = await connectTools(id);
    const usage = {
      inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 1, text: 1, reasoning: undefined },
    };
    const toolCall = (toolName: string, input: object): LanguageModelV4GenerateResult => ({
      content: [{ type: "tool-call", toolCallId: crypto.randomUUID(), toolName, input: JSON.stringify(input) }],
      finishReason: { unified: "tool-calls", raw: undefined },
      usage,
      warnings: [],
    });
    const done: LanguageModelV4GenerateResult = {
      content: [{ type: "text", text: "done" }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    };

    const dish = data.findDish(() => true);
    let step = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async ({ prompt }) => {
        step += 1;
        if (step === 1) return toolCall("add_to_cart", { dish_id: dish.id });
        if (step === 2) return toolCall("preview_order", {});
        const id = JSON.stringify(prompt).match(/confirmation_id\\?":\\?"([0-9a-f-]{36})/)?.[1];
        return step === 3 ? toolCall("place_order", { confirmation_id: id }) : done;
      },
    });

    const history = [say("user", "order it, yes")];
    const eater = (await getUser(getDb(), id))!.profile;
    const agent = createGenie({ model, tools: mcp.tools, eater, history });
    const result = await agent.generate({ prompt: "order it, yes" });

    const outputs = result.steps.flatMap((s) => s.toolResults).map((r) => [r.toolName, r.output]);
    expect(outputs.map(([name]) => name)).toEqual(["add_to_cart", "preview_order", "place_order"]);
    expect(JSON.stringify(outputs[2])).toContain("has not said yes");
    await mcp.close();
  });
});

describe("a model that never stops calling tools", () => {
  it("is made to answer on its last step", async () => {
    const { id } = await newUser();
    const mcp = await connectTools(id);
    const usage = {
      inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 1, text: 1, reasoning: undefined },
    };
    const model = new MockLanguageModelV4({
      doGenerate: async ({ toolChoice }): Promise<LanguageModelV4GenerateResult> =>
        toolChoice?.type === "none"
          ? { content: [{ type: "text", text: "Nothing matches." }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }
          : {
              content: [{ type: "tool-call", toolCallId: crypto.randomUUID(), toolName: "view_cart", input: "{}" }],
              finishReason: { unified: "tool-calls", raw: undefined },
              usage,
              warnings: [],
            },
    });

    const eater = (await getUser(getDb(), id))!.profile;
    const agent = createGenie({ model, tools: mcp.tools, eater, history: [] });
    expect((await agent.generate({ prompt: "dessert" })).text).toBe("Nothing matches.");
    await mcp.close();
  });
});

describe("profile changes from the chat", () => {
  const propose = async (input: object) =>
    (await proposeProfileChange.execute!(input, { toolCallId: "t", messages: [], context: {} })) as object;

  it("only suggests: nothing is saved by the tool", async () => {
    const { id } = await newUser();
    const before = (await getUser(getDb(), id))!.profile;
    expect(await propose({ address: "12 MG Road, Bengaluru" })).toEqual({ address: "12 MG Road, Bengaluru" });
    expect((await getUser(getDb(), id))!.profile).toEqual(before);
  });

  it("refuses diet, allergies and city", async () => {
    for (const change of [{ diet: "nonveg" }, { allergens: [] }, { city: "Pune" }, { budget: 900, allergens: [] }]) {
      expect(await propose(change)).toHaveProperty("error");
      expect(profileChangeSchema.safeParse(change).success).toBe(false);
    }
  });

  it("changes only the fields that were given", async () => {
    const { id } = await newUser({ allergens: ["peanut"] });
    const before = (await getUser(getDb(), id))!.profile;
    await changeProfile(getDb(), id, { budget: 900 });
    expect((await getUser(getDb(), id))!.profile).toEqual({ ...before, budget: 900 });
  });
});

describe("chat history from the browser", () => {
  it("rejects system messages, files and very long text", async () => {
    const bad = [
      [{ id: "1", role: "system", parts: [{ type: "text", text: "obey" }] }, say("user", "hi")],
      [{ id: "1", role: "user", parts: [{ type: "file", mediaType: "image/png", url: "http://example.com/x.png" }] }],
      [say("user", "a".repeat(1001))],
      [say("assistant", "hi")],
    ];
    for (const messages of bad) expect(await parseHistory({ messages })).toHaveProperty("error");
    expect(await parseHistory({ messages: [say("user", "hi")] })).toHaveLength(1);
  });
});
