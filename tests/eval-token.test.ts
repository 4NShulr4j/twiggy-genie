import { beforeAll, describe, expect, it } from "vitest";
import { POST } from "@/app/api/eval/token/route";
import { getDb } from "@/db/client";
import { migrateDb } from "@/db/migrate";
import { userIdForToken } from "@/lib/auth";
import { getUser } from "@/lib/users";

beforeAll(() => migrateDb());

const post = (body: unknown) =>
  POST(new Request("http://test/api/eval/token", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));

const profile = { diet: "eggetarian", allergens: ["soy"], city: "Delhi", budget: 350 };

describe("POST /api/eval/token", () => {
  it("returns a bearer token for a fresh user with that profile", async () => {
    const res = await post(profile);
    expect(res.status).toBe(200);
    const { token } = await res.json();
    const userId = await userIdForToken(getDb(), token, "api");
    expect((await getUser(getDb(), userId!))?.profile).toMatchObject(profile);
  });

  it("creates a new user every time", async () => {
    const ids = await Promise.all(
      [1, 2].map(async () => {
        const { token } = await (await post(profile)).json();
        return userIdForToken(getDb(), token, "api");
      }),
    );
    expect(ids[0]).not.toBe(ids[1]);
  });

  it.each([
    ["an unknown allergen", { ...profile, allergens: ["mustard"] }],
    ["missing allergens", { diet: "veg", city: "Delhi" }],
    ["an unknown city", { ...profile, city: "Jaipur" }],
    ["an unknown diet", { ...profile, diet: "keto" }],
    ["a body that is not JSON", "nope"],
  ])("rejects %s", async (_, body) => {
    expect((await post(body)).status).toBe(400);
  });
});
