import { describe, expect, it } from "vitest";
import { splitReply } from "@/lib/genie/replies";

describe("splitReply", () => {
  it("separates the reply from its suggestions", () => {
    expect(splitReply("Try the paneer tikka?\n>> Something cheaper | Add a naan")).toEqual({
      text: "Try the paneer tikka?",
      suggestions: ["Something cheaper", "Add a naan"],
    });
  });

  it("never offers a yes as a button", () => {
    expect(splitReply("Order it?\n>> yes | haan kar do | Make it two").suggestions).toEqual(["Make it two"]);
  });

  it("hides the marker while the reply is still streaming", () => {
    expect(splitReply("Here you go.\n>").text).toBe("Here you go.");
    expect(splitReply("Here you go.\n>> Some").text).toBe("Here you go.");
  });

  it("offers at most three short ones, and none if the model wrote none", () => {
    expect(splitReply(`Ok.\n>> a | b | c | d`).suggestions).toEqual(["a", "b", "c"]);
    expect(splitReply(`Ok.\n>> ${"x".repeat(41)} |`).suggestions).toEqual([]);
    expect(splitReply("Just text.")).toEqual({ text: "Just text.", suggestions: [] });
  });
});
