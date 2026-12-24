/**
 * Genie's one tool of its own (not on the MCP server). It changes nothing: it checks
 * the values and returns them for a card, where the user presses Save.
 */
import { dynamicTool, jsonSchema } from "ai";
import { z } from "zod";
import { profileChangeSchema } from "../users";

export const proposeProfileChange = dynamicTool({
  description:
    "Shows the user a card to change their delivery address or default budget (rupees). " +
    "Nothing changes until they press Save.",
  inputSchema: jsonSchema({
    type: "object",
    properties: { address: { type: "string" }, budget: { type: "integer" } },
    additionalProperties: false,
  }),
  execute: async (input) => {
    const change = profileChangeSchema.safeParse(input);
    return change.success ? change.data : { error: `INVALID: ${z.prettifyError(change.error)}` };
  },
});
