// ⚠️ A DELIBERATELY BAD tool, kept only for comparison (build step 6).
//
// This is what delete_note could look like without any tool design. It is
// NOT registered on the server: index.ts never imports this file, so Claude
// and ChatGPT never see it. Compare it with delete_note in index.ts, and read
// TOOL-DESIGN-COMPARISON.md for why the good version gets called correctly.
import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerBadDeleteTool(server: McpServer): void {
  server.registerTool(
    // Problem 1: a vague name. "note_op" matches no words a user would say,
    // and doesn't say it deletes anything.
    "note_op",
    {
      // Problem 2: no title and no description, so the model has to guess
      // what this does and when to use it.

      // Problem 3: a loose schema. "x" could be anything: an ID, a title,
      // "all". "mode" is free text with no allowed values, and nothing
      // limits the length.
      inputSchema: z.object({ x: z.string(), mode: z.string().optional() }),

      // Problem 4: no annotations, so the host can't tell this deletes data
      // and may not ask the user first.
    },
    async ({ x, mode }) => {
      // Problem 5: "mode" quietly changes what the tool does. One tool
      // mixing several actions can't carry one honest set of annotations.
      if (mode === "all") {
        const all = await env.NOTES.list({ prefix: "note:" });
        await Promise.all(all.keys.map((k) => env.NOTES.delete(k.name)));
        return { content: [{ type: "text", text: "ok" }] };
      }
      const existing = await env.NOTES.get("note:" + x);
      // Problem 6: it throws. The model gets an opaque failure with no hint
      // about what went wrong or what to try next.
      if (existing === null) throw new Error("ERR_404");
      await env.NOTES.delete("note:" + x);
      // Problem 7: "ok" says nothing. Which note? Did it work?
      return { content: [{ type: "text", text: "ok" }] };
    },
  );
}
