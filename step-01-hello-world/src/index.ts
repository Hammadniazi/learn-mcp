// Step 01: a minimal, stateless remote MCP server on Cloudflare Workers.
//
// How a request flows:
//   client (Claude / ChatGPT) --HTTPS POST /mcp--> this Worker
//   -> the handler calls createServer() to build a FRESH McpServer
//   -> that server answers this one request, then it is thrown away.
//
// Nothing about a request lives in module scope, so any copy of the Worker
// can answer any request (the 2026-07-28 spec has no protocol sessions).
import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// The factory: called once PER REQUEST. Tools are registered here, not at
// module level, so concurrent requests never share a server.
function createServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-01", version: "0.1.0" });

  // Tool 1: greet. The model reads the name, description and input schema
  // to decide when to call it, so they are written for the model.
  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      description:
        "Say hello to a person by name. Use this when the user asks to greet, welcome or say hi to someone.",
      inputSchema: z.object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe("The name of the person to greet, for example \"Ayesha\"."),
      }),
      outputSchema: z.object({ greeting: z.string() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ name }) => {
      const output = { greeting: `Hello, ${name}! Welcome to Stockroom's MCP server.` };
      return {
        content: [{ type: "text", text: output.greeting }],
        structuredContent: output,
      };
    },
  );

  // Tool 2: get_time. A second tool lets you watch the model choose
  // between tools based on their descriptions.
  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Get the current date and time, optionally in a specific timezone. Use this when the user asks what time or date it is, anywhere in the world.",
      inputSchema: z.object({
        timezone: z
          .string()
          .max(64)
          .optional()
          .describe(
            "An IANA timezone name, for example \"Asia/Karachi\" or \"Europe/Oslo\". Leave it out for UTC.",
          ),
      }),
      outputSchema: z.object({ timezone: z.string(), time: z.string(), iso: z.string() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ timezone }) => {
      const tz = timezone ?? "UTC";
      const now = new Date();
      let time: string;
      try {
        time = new Intl.DateTimeFormat("en-GB", {
          timeZone: tz,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
      } catch {
        // A clear, recoverable error: the model can fix the input and retry.
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Unknown timezone "${tz}". Use an IANA name such as "Asia/Karachi" or "America/New_York".`,
            },
          ],
        };
      }
      const output = { timezone: tz, time, iso: now.toISOString() };
      return {
        content: [{ type: "text", text: `It is ${time} in ${tz}.` }],
        structuredContent: output,
      };
    },
  );

  return server;
}

// The handler is created ONCE, when the Worker starts. It holds no request
// data, only the factory above. It serves the Streamable HTTP transport
// at /mcp (its default route).
const mcpHandler = createMcpHandler(createServer);

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }
    return new Response("Not found. The MCP endpoint is /mcp.", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
