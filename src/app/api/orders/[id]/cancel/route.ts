import { handle } from "@/lib/commerce/http";
import { tools } from "@/lib/commerce/tools";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, tools.cancel_order, { order_id: (await params).id });
}
