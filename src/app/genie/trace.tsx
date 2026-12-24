import type { DynamicToolUIPart } from "ai";

/** What each tool is doing, and what it did. */
const LABELS: Record<string, [string, string]> = {
  search_restaurants: ["Searching restaurants", "Searched restaurants"],
  get_menu: ["Reading the menu", "Read the menu"],
  add_to_cart: ["Adding to cart", "Added to cart"],
  update_cart: ["Updating cart", "Updated cart"],
  view_cart: ["Checking cart", "Checked cart"],
  preview_order: ["Previewing order", "Previewed order"],
  place_order: ["Placing order", "Placed order"],
  track_order: ["Tracking order", "Tracked order"],
  cancel_order: ["Cancelling order", "Cancelled order"],
  propose_profile_change: ["Preparing a profile change", "Suggested a profile change"],
};

/** The error text of a tool call the server refused, if it was refused. */
export const refusalOf = (part: DynamicToolUIPart) =>
  part.state === "output-available" ? (part.output as { error?: string } | null)?.error : part.errorText;

/** One line per tool call, expandable to show exactly what was sent and returned. */
export function ToolCall({ part }: { part: DynamicToolUIPart }) {
  const done = part.state === "output-available" || part.state === "output-error";
  const refused = done && Boolean(refusalOf(part));
  const [running, finished] = LABELS[part.toolName] ?? [part.toolName, part.toolName];
  const input = Object.entries((part.input ?? {}) as Record<string, unknown>)
    .filter(([key]) => !key.endsWith("_id")) // ids are noise here; they are in the details
    .map(([key, value]) => `${key.replaceAll("_", " ")}: ${value}`)
    .join(" · ");

  return (
    <details className={`trace ${!done ? "running" : refused ? "refused" : "ok"}`}>
      <summary>
        <span className="mark" aria-hidden="true">{!done ? "" : refused ? "✕" : "✓"}</span>
        {!done ? `${running}…` : refused ? `${running}: not allowed` : finished}
        {input && <small>{input}</small>}
      </summary>
      <pre>
        {JSON.stringify(
          { tool: part.toolName, input: part.input, output: part.state === "output-available" ? part.output : part.errorText },
          null,
          2,
        )}
      </pre>
    </details>
  );
}
