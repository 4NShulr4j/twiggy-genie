import { describe, expect, it } from "vitest";
import { mealIdeas } from "../src/app/genie/meal-ideas";

/** A time given as India's clock shows it. */
const at = (time: string) => mealIdeas(new Date(`2026-12-26T${time}:00+05:30`)).greeting;

describe("mealIdeas", () => {
  it("follows India's clock", () => {
    expect(["05:00", "10:59", "11:00", "16:00", "19:00", "23:00"].map(at)).toEqual(
      ["Good morning", "Good morning", "Lunch time", "Snack time", "Dinner time", "Late night hunger"],
    );
  });

  it("treats the small hours as late night", () => {
    expect(at("00:30")).toBe("Late night hunger");
    expect(at("04:59")).toBe("Late night hunger");
  });
});
