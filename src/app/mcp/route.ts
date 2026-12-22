import { getDb } from "@/db/client";
import { userIdForToken } from "@/lib/auth";
import { serveMcp } from "@/lib/mcp/handler";

/** Remote MCP server over Streamable HTTP, authenticated with a per-user bearer token. */
async function serve(request: Request): Promise<Response> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const userId = token ? await userIdForToken(getDb(), token, "api") : null;
  if (!token || !userId) {
    return Response.json(
      { error: "A valid bearer token is required." },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="twiggy"' } },
    );
  }
  return serveMcp(request, userId, token);
}

export { serve as GET, serve as POST, serve as DELETE };
