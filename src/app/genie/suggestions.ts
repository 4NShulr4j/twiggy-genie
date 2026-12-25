/**
 * Which restaurants to show under a reply. A model often searches more than once, and
 * the last search can be a broad fallback, so the cards are built from the whole reply:
 * searches for what was asked, with Genie's own pick first.
 */
import type { DynamicToolUIPart, UIMessage } from "ai";
import { splitReply } from "../../lib/genie/replies";
import type { Output } from "./types";

type Search = Output<"search_restaurants">;
type Restaurant = Search["restaurants"][number];
type Done = DynamicToolUIPart & { state: "output-available" };

const done = (part: UIMessage["parts"][number]): part is Done =>
  part.type === "dynamic-tool" && part.state === "output-available" && !(part.output as { error?: string }).error;

/** Did the search say what kind of food or which place, not only price, time or spice? */
const hasSubject = (part: Done) => {
  const input = (part.input ?? {}) as Record<string, unknown>;
  return Boolean(input.query || input.cuisine || input.restaurant_name);
};

/** Whole-name match, so "Cafe 7" is not found inside "Cafe 73". */
const mentions = (text: string, name: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text);

/** The card's content and the tool call to show it under, or null for no cards. */
export function suggestions(message: UIMessage): { toolCallId: string; result: Search } | null {
  const parts = message.parts.filter(done);
  const searches = parts.filter((p) => p.toolName === "search_restaurants");
  // Once something specific was asked for, a search for anything at all isn't a suggestion.
  const relevant = searches.some(hasSubject) ? searches.filter(hasSubject) : searches;
  const found = relevant.filter((p) => (p.output as Search).restaurants.length > 0);
  if (found.length === 0) return null;

  // Only what Genie said counts, not the follow-ups it offered.
  const reply = message.parts.map((p) => (p.type === "text" ? splitReply(p.text).text : "")).join(" ");
  const added = new Set(
    parts.filter((p) => p.toolName === "add_to_cart").map((p) => (p.input as { dish_id?: string }).dish_id),
  );
  // "Kadai Paneer (Large)" is usually written as "Kadai Paneer".
  const dishScore = (d: Restaurant["dishes"][number]) =>
    added.has(d.dish_id) ? 2 : mentions(reply, d.name.replace(/ \(.*\)$/, "")) ? 1 : 0;
  const score = (r: Restaurant) =>
    (r.dishes.some((d) => added.has(d.dish_id)) ? 4 : 0) +
    (mentions(reply, r.name) ? 2 : 0) +
    (r.dishes.some((d) => dishScore(d) > 0) ? 1 : 0);

  // Latest search first; a restaurant found twice keeps its latest dishes.
  const byId = new Map<string, Restaurant>();
  for (const part of [...found].reverse()) {
    for (const r of (part.output as Search).restaurants) {
      if (!byId.has(r.restaurant_id)) byId.set(r.restaurant_id, r);
    }
  }
  const restaurants = [...byId.values()]
    .map((r) => ({ ...r, dishes: [...r.dishes].sort((a, b) => dishScore(b) - dishScore(a)) }))
    .sort((a, b) => score(b) - score(a));

  const last = found.at(-1)!;
  return { toolCallId: last.toolCallId, result: { ...(last.output as Search), restaurants } };
}
