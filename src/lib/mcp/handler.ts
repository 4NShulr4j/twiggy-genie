import { createMcpHandler } from "@modelcontextprotocol/server";
import { createTwiggyServer } from "./server";

const handler = createMcpHandler(({ authInfo }) => createTwiggyServer(authInfo!.clientId));

/** Serves one MCP request for a user who has already been authenticated. */
export function serveMcp(request: Request, userId: string, token = "in-process"): Promise<Response> {
  return handler.fetch(request, { authInfo: { token, clientId: userId, scopes: [] } });
}
