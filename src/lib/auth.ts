import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "../db/client";
import { authTokens } from "../db/schema";

// ---------- Passwords ----------

const KEY_LENGTH = 64;

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** scrypt is deliberately slow and memory-hard; each password gets its own salt. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `${salt.toString("base64")}:${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt = "", key = ""] = stored.split(":");
  const expected = Buffer.from(key, "base64");
  const actual = await deriveKey(password, Buffer.from(salt, "base64"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// ---------- Tokens ----------

/** "session" tokens live in the web cookie; "api" tokens are MCP bearer tokens. */
export type TokenKind = "session" | "api";

export const TOKEN_TTL_DAYS: Record<TokenKind, number> = { session: 7, api: 60 };

// A token is 256 random bits, so a fast hash is enough (unlike a password).
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Returns the token itself. It is never stored, so this is the only time it can be read. */
export async function issueToken(db: Db, userId: string, kind: TokenKind): Promise<string> {
  const token = `tw_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + TOKEN_TTL_DAYS[kind] * 24 * 60 * 60 * 1000);
  await db.insert(authTokens).values({ tokenHash: hashToken(token), userId, kind, expiresAt });
  return token;
}

/** The only way the app turns a token into a user. Checks both kind and expiry. */
export async function userIdForToken(db: Db, token: string, kind: TokenKind): Promise<string | null> {
  const [row] = await db
    .select({ userId: authTokens.userId })
    .from(authTokens)
    .where(
      and(
        eq(authTokens.tokenHash, hashToken(token)),
        eq(authTokens.kind, kind),
        gt(authTokens.expiresAt, new Date()),
      ),
    );
  return row?.userId ?? null;
}

export async function revokeToken(db: Db, token: string): Promise<void> {
  await db.delete(authTokens).where(eq(authTokens.tokenHash, hashToken(token)));
}
