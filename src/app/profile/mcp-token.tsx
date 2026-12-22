"use client";

import { useActionState } from "react";
import { createMcpToken } from "../actions";

export function McpToken() {
  const [token, create, pending] = useActionState(createMcpToken, null);
  return (
    <form action={create}>
      <h2>Use Twiggy from your AI assistant</h2>
      <p>Create a token and add it to your MCP client, with the address of this site followed by /mcp.</p>
      {token && (
        <label>
          Copy it now. It is shown only once.
          <input readOnly value={token} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <button type="submit" disabled={pending}>Create MCP token</button>
    </form>
  );
}
