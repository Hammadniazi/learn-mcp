// The /mcp door: no token, a bad token, a token for another server, a
// removed member, and a good token.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { BASE, makeUser, mintToken, postMcp, rpc, worker } from "./helpers";
import { ORG_CLAIM } from "../src/auth-config";

describe("/mcp requires a valid token", () => {
  it("answers 401 with discovery info when there is no token", async () => {
    const res = await postMcp("tools/list", {});
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain('resource_metadata="http://localhost:5173/.well-known/oauth-protected-resource');
  });

  it("refuses a token that isn't ours", async () => {
    const res = await postMcp("tools/list", {}, "not-a-real-token");
    expect(res.status).toBe(401);
  });

  it("refuses a valid token issued for a different server (audience)", async () => {
    const user = await makeUser();
    const token = await mintToken({ sub: user.userId, [ORG_CLAIM]: user.orgId, aud: "https://other-server.example.test/mcp" });
    const res = await postMcp("tools/list", {}, token);
    expect(res.status).toBe(401);
  });

  it("refuses an expired token", async () => {
    const user = await makeUser();
    const token = await mintToken({ sub: user.userId, [ORG_CLAIM]: user.orgId, exp: Math.floor(Date.now() / 1000) - 60 });
    const res = await postMcp("tools/list", {}, token);
    expect(res.status).toBe(401);
  });

  it("answers 403 to a token with no company", async () => {
    const user = await makeUser();
    const token = await mintToken({ sub: user.userId });
    const res = await postMcp("tools/list", {}, token);
    expect(res.status).toBe(403);
  });

  it("answers 403 once the user is removed from the company, with the same token", async () => {
    const user = await makeUser();
    expect((await postMcp("tools/list", {}, user.token)).status).toBe(200);
    await env.DB.prepare('DELETE FROM "member" WHERE "userId" = ?').bind(user.userId).run();
    const res = await postMcp("tools/list", {}, user.token);
    expect(res.status).toBe(403);
  });

  it("serves tools/list with a good token", async () => {
    const user = await makeUser();
    const reply = (await rpc(user, "tools/list", {})) as { result: { tools: { name: string }[] } };
    expect(reply.result.tools.map((t) => t.name)).toContain("list_company_members");
  });
});

describe("tokens from someone else's auth server", () => {
  it("refuses a token whose issuer isn't our auth server", async () => {
    const user = await makeUser();
    const token = await mintToken({ sub: user.userId, [ORG_CLAIM]: user.orgId, iss: "https://evil.example.test" });
    const res = await postMcp("tools/list", {}, token);
    expect(res.status).toBe(401);
  });
});

describe("password guessing is slowed down", () => {
  it("answers 429 after a few wrong passwords from the same IP", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await worker().fetch("http://localhost:5173/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:5173", "cf-connecting-ip": "203.0.113.7" },
        body: JSON.stringify({ email: "nobody@example.test", password: "wrong-password-123" }),
      });
      statuses.push(res.status);
    }
    expect(statuses[0]).toBe(401); // a normal "wrong password" first
    expect(statuses).toContain(429); // then "too many requests"
  });
});

describe("CORS on /mcp", () => {
  // /mcp uses tokens in a header, never cookies, so a browser on another site
  // can't borrow a signed-in user's access: it would need the token itself.
  it("answers a browser's preflight without a token", async () => {
    const res = await worker().fetch("http://localhost:5173/mcp", {
      method: "OPTIONS",
      headers: { Host: "localhost:5173", origin: "http://localhost:6274", "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type" },
    });
    expect(res.ok).toBe(true);
    expect(res.headers.get("access-control-allow-origin")).not.toBeNull();
  });

  it("refuses a real request sent from a web page on an unknown site, even with a valid token", async () => {
    const user = await makeUser();
    const res = await worker().fetch("http://localhost:5173/mcp", {
      method: "POST",
      headers: {
        Host: "localhost:5173",
        Origin: "https://evil.example.test",
        Authorization: `Bearer ${user.token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/list",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(res.status).toBe(403);
  });
});

it("returns 404 outside /mcp", async () => {
  const response = await worker().fetch(`${BASE}/`);
  expect(response.status).toBe(404);
});
