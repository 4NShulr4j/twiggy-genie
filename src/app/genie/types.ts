import type { z } from "zod";
import type { tools } from "@/lib/commerce/tools";

/** What each tool returns, taken from the server's own schemas. Types only. */
export type Output<Name extends keyof typeof tools> = z.output<(typeof tools)[Name]["output"]>;
