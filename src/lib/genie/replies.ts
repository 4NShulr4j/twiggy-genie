/**
 * The model ends a reply with a line such as ">> Something cheaper | Show the menu".
 * It rides on the reply itself, so suggestions cost no extra model request.
 */
import { isYesToCancel } from "./confirm";

const MAX_SUGGESTIONS = 3;
const MAX_LENGTH = 40;

/** The words to show, and what to offer as buttons. Also safe on a half-streamed reply. */
export function splitReply(reply: string): { text: string; suggestions: string[] } {
  const at = reply.indexOf(">>");
  if (at === -1) return { text: reply.replace(/\s*>$/, ""), suggestions: [] };
  const suggestions = reply
    .slice(at + 2)
    .split("|")
    .map((s) => s.trim())
    // A button sends its words as the user's. The model must not get to write a "yes".
    .filter((s) => s && s.length <= MAX_LENGTH && !isYesToCancel(s)); // covers a plain yes too
  return { text: reply.slice(0, at).trimEnd(), suggestions: suggestions.slice(0, MAX_SUGGESTIONS) };
}
