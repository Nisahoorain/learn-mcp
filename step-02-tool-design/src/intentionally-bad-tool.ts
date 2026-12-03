/**
 * Intentionally bad example for Step 02. Do not register this tool.
 *
 * src/index.ts does not import this file, so the live Worker never offers
 * `do_note_stuff`. The handler does not read or write NOTES. See
 * intentionally-bad-tool.md for why list_notes, get_note, create_note, and
 * delete_note are the tools to ship instead.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/** A name that does not match how a sales rep asks for notes. */
export const intentionallyBadToolName = "do_note_stuff";

/**
 * Loose on purpose: every field is optional, text has no length limit, the id
 * is not checked, and `action` is any string rather than a fixed operation.
 */
export const intentionallyBadToolInput = z.object({
  text: z.string().optional(),
  id: z.string().optional(),
  action: z.string().optional(),
});

/** Registers the bad tool on a server you create only for this example. */
export function registerIntentionallyBadTool(server: McpServer): void {
  server.registerTool(
    intentionallyBadToolName,
    {
      description: "Does note stuff.",
      inputSchema: intentionallyBadToolInput,
    },
    async () => ({
      content: [{ type: "text" as const, text: "ok" }],
    }),
  );
}
