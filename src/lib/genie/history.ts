/** The chat history comes from the browser, so it is checked before a model sees it. */
import { safeValidateUIMessages, type UIMessage } from "ai";
import { textOf } from "./confirm";

const MAX_MESSAGES = 60;
const MAX_TEXT = 1000;
// No file parts (they can point at URLs) and no system messages.
const PARTS = new Set(["text", "dynamic-tool", "step-start", "reasoning"]);

export async function parseHistory(body: unknown): Promise<UIMessage[] | { error: string }> {
  const result = await safeValidateUIMessages({ messages: (body as { messages?: unknown } | null)?.messages });
  if (!result.success) return { error: "Invalid messages." };
  const messages = result.data;

  if (messages.length > MAX_MESSAGES) return { error: "This chat is very long. Please start a new one." };
  const allowed = messages.every((m) => m.role !== "system" && m.parts.every((p) => PARTS.has(p.type)));
  const last = messages.at(-1);
  if (!allowed || last?.role !== "user") return { error: "Invalid messages." };
  if (messages.some((m) => m.role === "user" && textOf(m).length > MAX_TEXT)) {
    return { error: `Keep messages under ${MAX_TEXT} characters.` };
  }
  return messages;
}
