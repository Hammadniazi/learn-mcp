// Proves the server keeps no request data between calls.
//
// We fire 20 tools/call requests to `greet` AT THE SAME TIME, each with a
// different name, and check that every reply carries its own name. If the
// McpServer (or anything holding request data) were shared at module level,
// concurrent calls could leak into each other and this test would catch it.
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// Every 2026-07-28 request carries its protocol version and the client's
// capabilities in _meta, because there is no handshake or session.
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

type ToolCallReply = {
  id: number;
  result?: { content: { type: string; text: string }[]; structuredContent?: { greeting: string } };
  error?: { message: string };
};

async function callTool(id: number, name: string, args: Record<string, unknown>): Promise<ToolCallReply> {
  const response = await exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers: {
      // A real client always sends Host. A fetch inside the test runtime
      // doesn't, and the handler rejects requests without it (it checks
      // Host to block DNS-rebinding attacks), so we set it ourselves.
      Host: "localhost",
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "tools/call",
      "Mcp-Name": name,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args, _meta: META },
    }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as ToolCallReply;
}

describe("stateless MCP server", () => {
  it("answers 20 concurrent greet calls, each with its own name", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `User${i + 1}`);

    // Promise.all starts all 20 requests before any of them finishes.
    const replies = await Promise.all(names.map((name, i) => callTool(i + 1, "greet", { name })));

    replies.forEach((reply, i) => {
      expect(reply.error).toBeUndefined();
      expect(reply.id).toBe(i + 1);
      const greeting = reply.result?.structuredContent?.greeting ?? "";
      expect(greeting).toContain(names[i]);
      // No other user's name may appear in this reply.
      for (const other of names) {
        if (other !== names[i]) expect(greeting).not.toMatch(new RegExp(`\\b${other}\\b`));
      }
    });
  });

  it("get_time returns a clear error for an unknown timezone", async () => {
    const reply = await callTool(99, "get_time", { timezone: "Mars/Base" });
    expect(reply.result).toMatchObject({ isError: true });
  });

  it("returns 404 outside /mcp", async () => {
    const response = await exports.default.fetch("http://localhost/");
    expect(response.status).toBe(404);
  });
});
