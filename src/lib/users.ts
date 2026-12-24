import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { profiles, users } from "../db/schema";
import { hashPassword, issueToken, verifyPassword } from "./auth";
import { CITIES, DEFAULT_BUDGET, DIETS, parseAllergen, parseCity } from "./domain";

// ---------- Input validation ----------

const allergenList = z.array(z.string()).transform((list, ctx) => {
  const parsed = list.map((raw) => {
    const allergen = parseAllergen(raw);
    if (!allergen) ctx.addIssue({ code: "custom", message: `Unknown allergen: ${raw}` });
    return allergen;
  });
  return [...new Set(parsed.filter((a) => a !== null))];
});

const cityName = z.string().transform((raw, ctx) => {
  const city = parseCity(raw);
  if (!city) {
    ctx.addIssue({ code: "custom", message: `City must be one of: ${Object.keys(CITIES).join(", ")}` });
    return z.NEVER;
  }
  return city;
});

/** The body of POST /api/eval/token. */
export const dietProfileSchema = z.object({
  diet: z.enum(DIETS),
  allergens: allergenList,
  city: cityName,
  budget: z.coerce.number().int().positive().max(100_000).default(DEFAULT_BUDGET),
});

export const profileSchema = dietProfileSchema.extend({
  address: z.string().trim().min(5, "Enter a delivery address").max(300),
});

/**
 * What the chat may change, after the user presses Save. Strict, so a request that
 * also names diet, allergies or city is rejected, not quietly trimmed.
 */
export const profileChangeSchema = z
  .strictObject({
    address: profileSchema.shape.address.optional(),
    budget: z.number().int().positive().max(100_000).optional(),
  })
  .refine((c) => c.address !== undefined || c.budget !== undefined, "Nothing to change.");

export type ProfileChange = z.output<typeof profileChangeSchema>;

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email"));

export const signupSchema = profileSchema.extend({
  name: z.string().trim().min(1, "Enter your name").max(80),
  email,
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export const loginSchema = z.object({ email, password: z.string().min(1).max(200) });

export type ProfileInput = z.output<typeof profileSchema>;

const toRow = (p: ProfileInput) => ({ ...p, ...CITIES[p.city] });

// ---------- Accounts ----------

/** Returns the new user's id, or null if the email is already registered. */
export async function registerUser(db: Db, input: z.output<typeof signupSchema>): Promise<string | null> {
  const { name, email, password, ...profile } = input;
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ name, email, passwordHash })
      .onConflictDoNothing()
      .returning({ id: users.id });
    if (!user) return null;
    await tx.insert(profiles).values({ userId: user.id, ...toRow(profile) });
    return user.id;
  });
}

// Compared against when the email is unknown, so both failures take equally long.
const dummyHash = hashPassword(randomUUID());

export async function checkLogin(db: Db, input: z.output<typeof loginSchema>): Promise<string | null> {
  const [user] = await db.select().from(users).where(eq(users.email, input.email));
  const ok = await verifyPassword(input.password, user?.passwordHash ?? (await dummyHash));
  return ok && user?.passwordHash ? user.id : null;
}

export async function getUser(db: Db, userId: string) {
  const [row] = await db
    .select({ id: users.id, name: users.name, email: users.email, profile: profiles })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, userId));
  return row ?? null;
}

export async function updateProfile(db: Db, userId: string, input: ProfileInput): Promise<void> {
  await db.update(profiles).set(toRow(input)).where(eq(profiles.userId, userId));
}

export async function changeProfile(db: Db, userId: string, change: ProfileChange): Promise<void> {
  await db.update(profiles).set(change).where(eq(profiles.userId, userId));
}

/** A fresh, password-less user for automated tests, with its MCP bearer token. */
export async function createEvalUser(db: Db, profile: z.output<typeof dietProfileSchema>): Promise<string> {
  const id = randomUUID();
  return db.transaction(async (tx) => {
    await tx.insert(users).values({ id, email: `eval-${id}@eval.invalid`, name: "Eval user" });
    await tx.insert(profiles).values({
      userId: id,
      ...toRow({ ...profile, address: `Test address, ${profile.city}` }),
    });
    return issueToken(tx, id, "api");
  });
}
