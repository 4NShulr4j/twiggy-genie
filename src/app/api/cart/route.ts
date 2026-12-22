import { handle } from "@/lib/commerce/http";
import { tools } from "@/lib/commerce/tools";

export const GET = (request: Request) => handle(request, tools.view_cart);
export const POST = (request: Request) => handle(request, tools.add_to_cart);
export const PATCH = (request: Request) => handle(request, tools.update_cart);
