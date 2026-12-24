import { createAgentUIStreamResponse } from "ai";
import { getDb } from "@/db/client";
import { usualOrders } from "@/lib/commerce/usuals";
import { createGenie } from "@/lib/genie/agent";
import { parseHistory } from "@/lib/genie/history";
import { connectTools } from "@/lib/genie/mcp-tools";
import { genieModel } from "@/lib/genie/model";
import { currentUser } from "@/lib/session";

export const maxDuration = 60;

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** The web chat. Uses the login cookie (SameSite=Lax), and streams text and tool calls. */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return fail("Please log in again.", 401);
  const model = genieModel();
  if (!model) return fail("Genie has no language model configured.", 503);

  const history = await parseHistory(await request.json().catch(() => null));
  if ("error" in history) return fail(history.error, 400);

  const usuals = await usualOrders(getDb(), user.id);
  const mcp = await connectTools(user.id);
  const agent = createGenie({ model, tools: mcp.tools, eater: user.profile, history, usuals });
  return createAgentUIStreamResponse({
    agent,
    uiMessages: history,
    abortSignal: request.signal,
    onEnd: () => mcp.close(),
    onError: (error) => {
      console.error("genie", error);
      return "Genie couldn't finish that. Please try again in a minute.";
    },
  });
}
