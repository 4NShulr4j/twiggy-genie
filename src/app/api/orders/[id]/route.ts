import { handle } from "@/lib/commerce/http";
import { tools } from "@/lib/commerce/tools";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, tools.track_order, { order_id: (await params).id });
}
