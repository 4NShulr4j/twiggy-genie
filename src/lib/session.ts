import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { issueToken, revokeToken, TOKEN_TTL_DAYS, userIdForToken } from "./auth";
import { getUser } from "./users";

const COOKIE = "session";

export async function startSession(userId: string): Promise<void> {
  const token = await issueToken(getDb(), userId, "session");
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TOKEN_TTL_DAYS.session * 24 * 60 * 60,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await revokeToken(getDb(), token);
  jar.delete(COOKIE);
}

/** The logged-in user with their profile, or null. */
export async function currentUser() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const userId = await userIdForToken(getDb(), token, "session");
  return userId ? getUser(getDb(), userId) : null;
}
