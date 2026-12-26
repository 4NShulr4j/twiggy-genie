/**
 * The "wait for yes" rule, in code. An MCP confirmation id proves that a preview
 * happened; this checks that the person then agreed to it in the chat. A model
 * cannot write a user message, so it cannot approve its own order.
 */
import type { UIMessage } from "ai";

const YES = new Set(["yes", "y", "yeah", "yep", "yup", "sure", "confirm", "confirmed", "haan", "han", "ha", "haa", "haanji", "हाँ", "हां", "हा"]);
const YES_PHRASES = /(?<![\p{L}\p{M}])(go ahead|do it|place it|place (the |my )?order|order it|order karo|kar ?do|kar de|kar dijiye|mangwa do|mangwa dijiye|bhej do|कर दो|कर दीजिए|मंगवा दो|मंगवा दीजिए)(?![\p{L}\p{M}])/gu;
const FILLER = new Set(["ok", "okay", "please", "pls", "thanks", "thank", "you", "ji", "now", "and", "i", "the", "order", "bhai", "जी"]);

/**
 * True only if the whole message is agreement. "yes but make it two" and "no" are
 * not: any word outside these lists means the person said something else.
 */
export function isYes(text: string): boolean {
  let agreed = false;
  const rest = text.toLowerCase().replace(YES_PHRASES, () => {
    agreed = true;
    return " ";
  });
  for (const word of rest.split(/[^\p{L}\p{N}\p{sc=Devanagari}']+/u).filter(Boolean)) {
    if (YES.has(word)) agreed = true;
    else if (!FILLER.has(word)) return false;
  }
  return agreed;
}

export const textOf = (message: UIMessage) =>
  message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();

/** The previews in one message, oldest first. `order` describes what the user was shown. */
const previewsIn = (message: UIMessage) =>
  message.parts.flatMap((p) => {
    if (p.type !== "dynamic-tool" || p.toolName !== "preview_order" || p.state !== "output-available") return [];
    const out = (p.output ?? {}) as Record<string, unknown>;
    if (typeof out.confirmation_id !== "string") return [];
    const order = JSON.stringify([out.restaurant_name, out.items, out.total, out.delivery_address]);
    return [{ id: out.confirmation_id, order }];
  });

/**
 * How many times in a row the user has said yes to this order. Zero if the id is
 * not from the latest preview, or that preview was only made in the current turn.
 * A repeat preview of the very same order keeps the yeses already given to it;
 * any change to the order starts again.
 */
export function yesCount(history: UIMessage[], confirmationId: string): number {
  const previews = history.flatMap((message, at) =>
    message.role === "assistant" ? previewsIn(message).map((p) => ({ ...p, at })) : [],
  );
  const latest = previews.at(-1);
  if (latest?.id !== confirmationId) return 0;
  const firstShown = previews[previews.findLastIndex((p) => p.order !== latest.order) + 1]!;

  let count = 0;
  for (const message of history.slice(firstShown.at + 1)) {
    if (message.role === "user") count = isYes(textOf(message)) ? count + 1 : 0;
  }
  return count;
}

// "yes, cancel it" is agreement here, though "cancel" is never agreement to an order.
const CANCEL = /(?<![\p{L}\p{M}])(?:cancel(?: it| that| the order| my order| order)?(?: kar ?do| kar dijiye| karo)?|(?:कैंसल|कैंसिल)(?: कर दो| कर दीजिए)?)(?![\p{L}\p{M}])/gu;

export const isYesToCancel = (text: string) => isYes(text.toLowerCase().replace(CANCEL, " yes "));

/**
 * True if the last reply already tried to cancel this order (and so asked), and the
 * user's next message agreed. A model can't do both in one turn.
 */
export function agreedToCancel(history: UIMessage[], orderId: string): boolean {
  const [asked, answer] = history.slice(-2);
  if (asked?.role !== "assistant" || answer?.role !== "user") return false;
  const tried = asked.parts.some(
    (p) => p.type === "dynamic-tool" && p.toolName === "cancel_order" && (p.input as { order_id?: string })?.order_id === orderId,
  );
  return tried && isYesToCancel(textOf(answer));
}
