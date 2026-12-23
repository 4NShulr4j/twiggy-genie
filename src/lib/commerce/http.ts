/** Runs one of the tools as a REST request. */
import { z } from "zod";
import { getDb, type Db } from "../../db/client";
import { userIdForToken } from "../auth";
import { currentUser } from "../session";
import { CommerceError } from "./errors";

const STATUS: Record<CommerceError["code"], number> = {
  INVALID: 400,
  NOT_ALLOWED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
};

/** A bearer token if one is sent, otherwise the web session cookie (SameSite=Lax). */
export async function requestUserId(request: Request): Promise<string | null> {
  const header = request.headers.get("authorization");
  if (header) return userIdForToken(getDb(), header.replace(/^Bearer /i, ""), "api");
  return (await currentUser())?.id ?? null;
}

// Query strings are all text; these are the filters that are not.
const NUMBERS = ["max_price", "min_spice_level", "max_spice_level", "min_rating", "max_eta_minutes", "limit"];
const BOOLEANS = ["veg_only"];

async function readInput(request: Request): Promise<unknown> {
  if (request.method !== "GET") {
    const text = await request.text();
    return text ? JSON.parse(text) : {};
  }
  return Object.fromEntries(
    [...new URL(request.url).searchParams].map(([key, value]) => {
      if (NUMBERS.includes(key) && value !== "") return [key, Number(value)];
      if (BOOLEANS.includes(key) && (value === "true" || value === "false")) return [key, value === "true"];
      return [key, value];
    }),
  );
}

type Runnable<I extends z.ZodObject> = {
  input: I;
  run: (db: Db, userId: string, input: z.output<I>) => Promise<unknown>;
};

export async function handle<I extends z.ZodObject>(
  request: Request,
  tool: Runnable<I>,
  fromPath: Record<string, string> = {},
): Promise<Response> {
  const userId = await requestUserId(request);
  if (!userId) return Response.json({ error: "Not signed in." }, { status: 401 });

  let raw: unknown;
  try {
    raw = await readInput(request);
  } catch {
    return Response.json({ error: "The body is not valid JSON." }, { status: 400 });
  }
  const input = tool.input.safeParse({ ...(raw as object), ...fromPath });
  if (!input.success) return Response.json({ error: z.prettifyError(input.error) }, { status: 400 });

  try {
    return Response.json(await tool.run(getDb(), userId, input.data));
  } catch (error) {
    if (!(error instanceof CommerceError)) throw error;
    return Response.json({ error: error.message, code: error.code }, { status: STATUS[error.code] });
  }
}
