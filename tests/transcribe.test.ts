import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { audioProblem, MAX_AUDIO_BYTES, transcribe } from "@/lib/genie/transcribe";

describe("voice input", () => {
  it("takes only a short audio recording", () => {
    expect(audioProblem("audio/webm", 1000)).toBeNull();
    expect(audioProblem("text/plain", 1000)).toMatch(/recording/);
    expect(audioProblem("audio/webm", 0)).toMatch(/empty/);
    expect(audioProblem("audio/webm", MAX_AUDIO_BYTES + 1)).toMatch(/too long/);
  });

  it("returns the words the model heard", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: {
        content: [{ type: "text", text: " do masala dosa mangwa do \n" }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      },
    });
    expect(await transcribe(model, new Uint8Array([1]), "audio/webm")).toBe("do masala dosa mangwa do");
  });
});
