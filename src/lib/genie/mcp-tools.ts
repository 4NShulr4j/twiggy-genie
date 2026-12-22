/**
 * Genie is an ordinary MCP client of Twiggy's own server, so it gets exactly the
 * tools, schemas and rules that Claude or Cursor get. The HTTP requests are handed
 * straight to the MCP handler in the same process, so there is no network hop and
 * no token to mint.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import { serveMcp } from "../mcp/handler";

export async function connectTools(userId: string) {
  const client = new Client({ name: "genie", version: "0.1.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://genie.internal/mcp"), {
      fetch: async (url, init) => serveMcp(new Request(url, init), userId),
    }),
  );

  const { tools: listed } = await client.listTools();
  const tools: ToolSet = Object.fromEntries(
    listed.map((tool) => [
      tool.name,
      dynamicTool({
        description: tool.description,
        inputSchema: jsonSchema(tool.inputSchema as Parameters<typeof jsonSchema>[0]),
        execute: async (input) => {
          const result = await client.callTool({ name: tool.name, arguments: input as Record<string, unknown> });
          if (!result.isError) return result.structuredContent;
          // A refusal is something for the model to read and explain, not a crash.
          return { error: result.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
        },
      }),
    ]),
  );

  return { tools, close: () => client.close() };
}
