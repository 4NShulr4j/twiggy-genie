/**
 * An order's progress as server-sent events. The simulator works from the clock,
 * so the server checks the order on a timer and sends it only when it has changed.
 */
import type { Db } from "../../db/client";
import { trackOrder } from "./orders";

type Order = Awaited<ReturnType<typeof trackOrder>>;

const CHECK_EVERY_MS = 2000;
// Ends before the hosting limit on one request (300s); the browser then reconnects.
const STREAM_FOR_MS = 240_000;

const finished = (order: Order) => order.status === "DELIVERED" || order.status === "CANCELLED";

export async function orderEvents(
  db: Db,
  userId: string,
  orderId: string,
  { checkEveryMs = CHECK_EVERY_MS, streamForMs = STREAM_FOR_MS, signal = undefined as AbortSignal | undefined } = {},
): Promise<ReadableStream<Uint8Array>> {
  // Read once before streaming, so an unknown or foreign order is an ordinary error.
  let order = await trackOrder(db, userId, { order_id: orderId });
  const endAt = Date.now() + streamForMs;
  const encoder = new TextEncoder();
  let sent = "";
  let stopped = false;

  return new ReadableStream({
    async start(controller) {
      const send = () => {
        const data = JSON.stringify(order);
        if (data !== sent) controller.enqueue(encoder.encode(`data: ${data}\n\n`));
        sent = data;
      };
      controller.enqueue(encoder.encode(`retry: ${checkEveryMs}\n\n`));
      send();
      while (!finished(order) && Date.now() < endAt) {
        await new Promise((resolve) => setTimeout(resolve, checkEveryMs));
        if (stopped || signal?.aborted) break;
        order = await trackOrder(db, userId, { order_id: orderId });
        if (stopped) break;
        send();
      }
      if (!stopped) controller.close();
    },
    cancel() {
      stopped = true;
    },
  });
}
