import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { migrateDb } from "@/db/migrate";
import { authTokens } from "@/db/schema";
import { issueToken, revokeToken, userIdForToken } from "@/lib/auth";
import { checkLogin, getUser, registerUser, signupSchema, updateProfile, profileSchema } from "@/lib/users";

const account = signupSchema.parse({
  name: "Asha",
  email: "Asha@Example.com",
  password: "correct horse",
  address: "4 Park Street",
  city: "bangalore",
  diet: "jain",
  allergens: ["Peanuts", "tree nut", "peanut"],
});

let userId: string;

beforeAll(async () => {
  await migrateDb();
  userId = (await registerUser(getDb(), account))!;
});

describe("accounts", () => {
  it("normalises the profile and places the user in their city", async () => {
    const user = await getUser(getDb(), userId);
    expect(user?.email).toBe("asha@example.com");
    expect(user?.profile).toMatchObject({
      city: "Bengaluru",
      lat: 12.968,
      allergens: ["peanut", "tree_nut"],
      budget: 500,
    });
  });

  it("refuses a second account for the same email", async () => {
    expect(await registerUser(getDb(), account)).toBeNull();
  });

  it("logs in only with the right password", async () => {
    const email = "asha@example.com";
    expect(await checkLogin(getDb(), { email, password: "correct horse" })).toBe(userId);
    expect(await checkLogin(getDb(), { email, password: "wrong horse" })).toBeNull();
    expect(await checkLogin(getDb(), { email: "no@example.com", password: "correct horse" })).toBeNull();
  });

  it("updates one user's profile without touching another's", async () => {
    const otherId = (await registerUser(getDb(), { ...account, email: "ravi@example.com" }))!;
    await updateProfile(getDb(), userId, profileSchema.parse({ ...account, diet: "veg", city: "Pune" }));
    expect((await getUser(getDb(), userId))?.profile).toMatchObject({ diet: "veg", city: "Pune" });
    expect((await getUser(getDb(), otherId))?.profile).toMatchObject({ diet: "jain", city: "Bengaluru" });
  });
});

describe("tokens", () => {
  it("works only as the kind it was issued for", async () => {
    const token = await issueToken(getDb(), userId, "session");
    expect(await userIdForToken(getDb(), token, "session")).toBe(userId);
    expect(await userIdForToken(getDb(), token, "api")).toBeNull();
  });

  it("stops working once revoked or expired", async () => {
    const revoked = await issueToken(getDb(), userId, "api");
    await revokeToken(getDb(), revoked);
    expect(await userIdForToken(getDb(), revoked, "api")).toBeNull();

    const expired = await issueToken(getDb(), userId, "api");
    await getDb().update(authTokens).set({ expiresAt: new Date(0) }).where(eq(authTokens.userId, userId));
    expect(await userIdForToken(getDb(), expired, "api")).toBeNull();
  });

  it("is not stored in readable form", async () => {
    const token = await issueToken(getDb(), userId, "api");
    const rows = await getDb().select().from(authTokens);
    expect(JSON.stringify(rows)).not.toContain(token);
  });
});
