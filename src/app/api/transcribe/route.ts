import { genieModel } from "@/lib/genie/model";
import { audioProblem, transcribe } from "@/lib/genie/transcribe";
import { currentUser } from "@/lib/session";

export const maxDuration = 30;

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** Voice input for the web chat. The body is the recording itself; nothing is stored. */
export async function POST(request: Request) {
  if (!(await currentUser())) return fail("Please log in again.", 401);
  const model = genieModel();
  if (!model) return fail("Genie has no language model configured.", 503);

  const mediaType = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
  const audio = new Uint8Array(await request.arrayBuffer());
  const problem = audioProblem(mediaType, audio.byteLength);
  if (problem) return fail(problem, 400);

  try {
    return Response.json({ text: await transcribe(model, audio, mediaType) });
  } catch (error) {
    console.error("transcribe", error);
    return fail("Couldn't write that down. Try again in a minute, or type it.", 502);
  }
}
