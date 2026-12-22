import { handle } from "@/lib/commerce/http";
import { tools } from "@/lib/commerce/tools";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, tools.get_menu, { restaurant_id: (await params).id });
}
