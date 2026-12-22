"use client";

import { useActionState, useSyncExternalStore } from "react";
import { createMcpToken } from "../actions";

/** This site's address. The server can't know it, so it renders a placeholder first. */
const useOrigin = () =>
  useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

export function McpToken() {
  const [token, create, pending] = useActionState(createMcpToken, null);
  const origin = useOrigin();

  return (
    <form action={create}>
      <h2>Use Twiggy from your AI assistant</h2>
      <p>Add this MCP server to Claude, Cursor or any MCP client, with a token as the bearer token.</p>
      <label>
        Server address
        <input readOnly value={`${origin}/mcp`} onFocus={(e) => e.target.select()} />
      </label>
      {token && (
        <label>
          Your token. Copy it now: it is shown only once.
          <input readOnly value={token} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <button type="submit" disabled={pending}>Create MCP token</button>
    </form>
  );
}
