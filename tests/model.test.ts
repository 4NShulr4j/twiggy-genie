import { APICallError, generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { withBackup } from "@/lib/genie/model";

const says = (text: string) =>
  new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
      warnings: [],
    },
  });

const fails = (statusCode: number) =>
  new MockLanguageModelV4({
    doGenerate: () => {
      throw new APICallError({ message: "no", url: "https://example.test", requestBodyValues: {}, statusCode });
    },
  });

describe("withBackup", () => {
  it("uses the backup when the first model is over its quota", async () => {
    const { text } = await generateText({ model: withBackup(fails(429), says("from backup")), prompt: "hi" });
    expect(text).toBe("from backup");
  });

  it("does not hide other errors", async () => {
    const model = withBackup(fails(400), says("from backup"));
    await expect(generateText({ model, prompt: "hi", maxRetries: 0 })).rejects.toThrow("no");
  });
});
