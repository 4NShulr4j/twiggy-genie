/** Picks the model from whichever credential is configured. GENIE_MODEL overrides the model id. */
import { createGoogle, google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { APICallError, wrapLanguageModel, type LanguageModel } from "ai";

type Model = Extract<Parameters<typeof wrapLanguageModel>[0]["model"], { specificationVersion: "v4" }>;

const overQuota = (error: unknown) => APICallError.isInstance(error) && error.statusCode === 429;

/**
 * Sends a request to the backup when the first model is over its quota. The free tier
 * is small and shared by every user, so without this the chat would stop for the day.
 * Other errors are passed on: they would fail on the backup too.
 */
export function withBackup(model: Model, backup: Model) {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      wrapGenerate: async ({ doGenerate, params }) => {
        try {
          return await doGenerate();
        } catch (error) {
          if (!overQuota(error)) throw error;
          return backup.doGenerate(params);
        }
      },
      wrapStream: async ({ doStream, params }) => {
        try {
          return await doStream();
        } catch (error) {
          if (!overQuota(error)) throw error;
          return backup.doStream(params);
        }
      },
    },
  });
}

export function genieModel(): LanguageModel | null {
  const { GOOGLE_GENERATIVE_AI_API_KEY, GEMINI_BACKUP_KEY, GROQ_API_KEY, AI_GATEWAY_API_KEY, VERCEL_OIDC_TOKEN, VERCEL, GENIE_MODEL } =
    process.env;
  if (GOOGLE_GENERATIVE_AI_API_KEY) {
    const id = GENIE_MODEL || "gemini-3.5-flash-lite";
    if (!GEMINI_BACKUP_KEY) return google(id);
    return withBackup(google(id), createGoogle({ apiKey: GEMINI_BACKUP_KEY })(id));
  }
  if (GROQ_API_KEY) return groq(GENIE_MODEL || "openai/gpt-oss-120b");
  // A "provider/model" string goes through Vercel AI Gateway.
  if (AI_GATEWAY_API_KEY || VERCEL_OIDC_TOKEN || VERCEL) return GENIE_MODEL || "google/gemini-3.8-flash";
  return null;
}
