import type { DynamicToolUIPart } from "ai";

const LABELS: Record<string, string> = {
  search_restaurants: "Searching restaurants",
  get_menu: "Reading the menu",
  add_to_cart: "Adding to cart",
  update_cart: "Updating cart",
  view_cart: "Checking cart",
  preview_order: "Previewing order",
  place_order: "Placing order",
  track_order: "Tracking order",
  cancel_order: "Cancelling order",
};

/** The error text of a tool call the server refused, if it was refused. */
export const refusalOf = (part: DynamicToolUIPart) =>
  part.state === "output-available" ? (part.output as { error?: string } | null)?.error : part.errorText;

/** One line per tool call, expandable to show exactly what was sent and returned. */
export function ToolCall({ part }: { part: DynamicToolUIPart }) {
  const done = part.state === "output-available" || part.state === "output-error";
  const mark = !done ? "…" : refusalOf(part) ? "✕" : "✓";
  const input = Object.entries((part.input ?? {}) as Record<string, unknown>)
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ");

  return (
    <details className="trace">
      <summary>
        {mark} {LABELS[part.toolName] ?? part.toolName} <small>{input}</small>
      </summary>
      <code>{part.toolName}</code>
      <pre>{JSON.stringify({ input: part.input, output: part.state === "output-available" ? part.output : part.errorText }, null, 2)}</pre>
    </details>
  );
}
