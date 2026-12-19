// Step 05: Stockroom's sales assistant, with its business data in Neon Postgres.
//
// How a request flows:
//   client (Claude / ChatGPT) --HTTPS POST /mcp--> this Worker
//   -> the token check finds out who is calling, and for which company (D1)
//   -> the handler calls createServer() to build a FRESH McpServer
//   -> a tool reads the data it needs, and the server is thrown away.
//
// Two databases, two jobs:
//   D1   (env.DB)     sign-in data only: users, companies, roles, OAuth
//   Neon (src/db.ts)  business data: the company's sales
import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import type { McpRequestContext } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { z } from "zod";
import { auth } from "./auth";
import { consentPage, loginPage } from "./pages";
import { ForbiddenError, resolveCaller, type Caller } from "./identity";

// ---------------------------------------------------------------------------
// Errors the model can recover from
// ---------------------------------------------------------------------------

// A tool error is a normal result with isError: true. The model reads the
// text, so each message says what went wrong AND what to do next. We never
// throw from a tool: a thrown error gives the model nothing to act on.
function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

// ---------------------------------------------------------------------------
// The server: a fresh one per request, so concurrent requests share nothing.
// ---------------------------------------------------------------------------

// The caller travels from the auth check to the tools inside the SDK's
// authInfo.extra. The handler below puts it there after verifying the token.
function callerFrom(ctx: McpRequestContext): Caller {
  const caller = ctx.authInfo?.extra?.caller as Caller | undefined;
  if (!caller) {
    // Can't happen: /mcp only reaches the handler after the auth check. If
    // it ever did, failing closed is safer than serving an unknown caller.
    throw new Error("No verified caller on this request.");
  }
  return caller;
}

function createServer(ctx: McpRequestContext): McpServer {
  // Who is calling: user, company and role, for every tool in this
  // request. Never taken from tool arguments.
  const caller = callerFrom(ctx);
  const server = new McpServer({ name: "learn-mcp-step-05", version: "0.5.0" });

  // Admin-only. It's listed for everyone (hiding a tool doesn't stop a direct
  // call anyway), and the ROLE CHECK below runs on every call. The role was
  // read from the membership table for this very request, so a demoted admin
  // loses access on their next call.
  server.registerTool(
    "list_company_members",
    {
      title: "List company members (admins only)",
      description:
        "List the people in your company who can use this server: name, email and role (admin or member). " +
        "Only company admins can use it; for anyone else it returns a permission error.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        members: z.array(
          z.object({
            name: z.string(),
            email: z.string(),
            role: z.enum(["admin", "member"]),
          }),
        ),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      if (caller.role !== "admin") {
        // A 403-style answer: who you are is known, but you aren't allowed.
        // It says what to do, and leaks nothing about the members.
        return toolError("Permission denied (403): only company admins can list members. Ask an admin of your company if you need this.");
      }
      let rows: { name: string; email: string; role: string }[];
      try {
        // Scoped by the caller's company from the token, never an argument.
        const result = await env.DB.prepare(
          'SELECT u."name" AS name, u."email" AS email, m."role" AS role FROM "member" m JOIN "user" u ON u."id" = m."userId" WHERE m."organizationId" = ? ORDER BY u."name" LIMIT 200',
        )
          .bind(caller.orgId)
          .all<{ name: string; email: string; role: string }>();
        rows = result.results;
      } catch (err) {
        console.error("list_company_members: D1 failed", err);
        return toolError("The member list didn't load. Nothing was changed. Try again in a moment.");
      }
      const members = rows.map((r) => ({
        name: r.name,
        email: r.email,
        role: r.role === "admin" || r.role === "owner" ? ("admin" as const) : ("member" as const),
      }));
      const lines = members.map((m) => `- ${m.name} <${m.email}>: ${m.role}`);
      return {
        content: [{ type: "text", text: `${members.length} member(s):\n${lines.join("\n")}` }],
        structuredContent: { members },
      };
    },
  );

  return server;
}

// The handler is created ONCE, when the Worker starts. It holds no request
// data, only the factory above. It serves the Streamable HTTP transport
// at /mcp (its default route).
const mcpHandler = createMcpHandler(createServer);

// /mcp behind the token. requireMcpAuth checks the token's signature
// (against our own signing keys), issuer, audience and expiry. A request
// with no valid token gets a 401 whose WWW-Authenticate header points to
// /.well-known/oauth-protected-resource, which starts the sign-in.
// The audience check means a token issued for any other server is refused.
const protectedMcp = requireMcpAuth(
  auth,
  async (request, claims) => {
    let caller: Caller;
    try {
      caller = await resolveCaller(claims, env.DB);
    } catch (err) {
      if (err instanceof ForbiddenError) {
        // Signed in, but not allowed: 403, not 401, so the client doesn't
        // loop back into sign-in.
        return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: err.message } }, { status: 403 });
      }
      throw err;
    }
    const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    const scopes = typeof claims.scope === "string" ? claims.scope.split(" ") : [];
    return mcpHandler.fetch(request, {
      authInfo: { token, clientId: caller.clientId, scopes, expiresAt: claims.exp, extra: { caller } },
    });
  },
  { resource: `${env.BETTER_AUTH_URL}/mcp` },
);

export default {
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      // A CORS preflight (OPTIONS) never carries a token, by design: the
      // browser asks "may I send an Authorization header?" before sending it.
      // So the MCP handler answers it with its CORS headers, and every real
      // request still goes through the token check.
      if (request.method === "OPTIONS") return mcpHandler.fetch(request);
      return protectedMcp(request);
    }
    // Better Auth: sign-in, the OAuth endpoints, and the discovery
    // documents clients read after a 401 (/.well-known/...).
    if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/.well-known/")) {
      return auth.handler(request);
    }
    // The pages a person sees while connecting (src/pages.ts).
    if (url.pathname === "/login" && request.method === "GET") return loginPage();
    if (url.pathname === "/consent" && request.method === "GET") return consentPage();
    return new Response("Not found. The MCP endpoint is /mcp.", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
