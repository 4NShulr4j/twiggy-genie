/**
 * The "wait for yes" rule, in code. An MCP confirmation id proves that a preview
 * happened; this checks that the person then agreed to it in the chat. A model
 * cannot write a user message, so it cannot approve its own order.
 */
import type { UIMessage } from "ai";

const YES = new Set(["yes", "y", "yeah", "yep", "yup", "sure", "confirm", "confirmed", "haan", "han"]);
const YES_PHRASES = /\b(go ahead|do it|place it|place (the |my )?order|order it|kar do)\b/g;
const FILLER = new Set(["ok", "okay", "please", "pls", "thanks", "thank", "you", "ji", "now", "and", "i", "the", "order"]);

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
  for (const word of rest.split(/[^\p{L}\p{N}']+/u).filter(Boolean)) {
    if (YES.has(word)) agreed = true;
    else if (!FILLER.has(word)) return false;
  }
  return agreed;
}

export const textOf = (message: UIMessage) =>
  message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();

/** The confirmation ids of the previews in one message, oldest first. */
const previewIds = (message: UIMessage): string[] =>
  message.parts.flatMap((p) => {
    if (p.type !== "dynamic-tool" || p.toolName !== "preview_order" || p.state !== "output-available") return [];
    const id = (p.output as { confirmation_id?: unknown } | null)?.confirmation_id;
    return typeof id === "string" ? [id] : [];
  });

/**
 * How many times in a row the user has said yes since being shown this preview.
 * Zero if it is not the latest preview, or was only just made in the current turn.
 */
export function yesCount(history: UIMessage[], confirmationId: string): number {
  const shownAt = history.findLastIndex((m) => m.role === "assistant" && previewIds(m).length > 0);
  if (shownAt === -1 || previewIds(history[shownAt]!).at(-1) !== confirmationId) return 0;

  let count = 0;
  for (const message of history.slice(shownAt + 1)) {
    if (message.role === "user") count = isYes(textOf(message)) ? count + 1 : 0;
  }
  return count;
}
