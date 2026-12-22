import { handle } from "@/lib/commerce/http";
import { tools } from "@/lib/commerce/tools";

export const POST = (request: Request) => handle(request, tools.preview_order);
