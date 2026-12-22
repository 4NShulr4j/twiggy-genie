import { z } from "zod";
import { getDb } from "@/db/client";
import { createEvalUser, dietProfileSchema } from "@/lib/users";

/**
 * Required by the challenge's automated tests. It is open by design: it only ever
 * creates a new, empty user and can't reach anyone else's data.
 */
export async function POST(request: Request): Promise<Response> {
  const body: unknown = await request.json().catch(() => null);
  const parsed = dietProfileSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  }
  const token = await createEvalUser(getDb(), parsed.data);
  return Response.json({ token });
}
