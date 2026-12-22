import { handle } from "@/lib/commerce/http";
import { tools } from "@/lib/commerce/tools";

export const GET = (request: Request) => handle(request, tools.search_restaurants);
