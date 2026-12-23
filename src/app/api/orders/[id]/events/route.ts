import { getDb } from "@/db/client";
import { CommerceError } from "@/lib/commerce/errors";
import { requestUserId } from "@/lib/commerce/http";
import { orderEvents } from "@/lib/commerce/order-events";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await requestUserId(request);
  if (!userId) return Response.json({ error: "Not signed in." }, { status: 401 });

  try {
    const stream = await orderEvents(getDb(), userId, (await params).id, { signal: request.signal });
    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" },
    });
  } catch (error) {
    if (!(error instanceof CommerceError)) throw error;
    return Response.json({ error: error.message, code: error.code }, { status: 404 });
  }
}
