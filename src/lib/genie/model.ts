/** Picks the model from whichever credential is configured. GENIE_MODEL overrides the model id. */
import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

export function genieModel(): LanguageModel | null {
  const { GOOGLE_GENERATIVE_AI_API_KEY, GROQ_API_KEY, AI_GATEWAY_API_KEY, VERCEL_OIDC_TOKEN, VERCEL, GENIE_MODEL } =
    process.env;
  if (GOOGLE_GENERATIVE_AI_API_KEY) return google(GENIE_MODEL || "gemini-3.5-flash-lite");
  if (GROQ_API_KEY) return groq(GENIE_MODEL || "openai/gpt-oss-120b");
  // A "provider/model" string goes through Vercel AI Gateway.
  if (AI_GATEWAY_API_KEY || VERCEL_OIDC_TOKEN || VERCEL) return GENIE_MODEL || "google/gemini-3.8-flash";
  return null;
}
