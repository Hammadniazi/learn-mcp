// Shared test helpers: make users, mint access tokens, call /mcp.
import { env, exports } from "cloudflare:workers";
import { auth } from "../src/auth";
import { ORG_CLAIM } from "../src/auth-config";

export const BASE = env.BETTER_AUTH_URL; // http://localhost:5173 in tests
export const RESOURCE = `${BASE}/mcp`;
export const TEST_CLIENT = "https://client.example.test/oauth/client.json";

// Every 2026-07-28 request carries its protocol version and the client's
// capabilities in _meta, because there is no handshake or session.
export const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

export type ToolResult = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};
export type Reply = { id: number; result?: ToolResult; error?: { message: string } };

export interface TestUser {
  userId: string;
  orgId: string;
  token: string;
}

let counter = 0;

/**
 * Signs up a user the normal way (so the hook gives them a personal company
 * as admin), then mints an access token for /mcp signed with the server's
 * own keys. It is the same kind of token the OAuth flow issues; we skip the
 * browser part of the flow, which needs a real client and a person.
 */
export async function makeUser(name = "Tester"): Promise<TestUser> {
  const email = `user${++counter}-${crypto.randomUUID().slice(0, 8)}@example.test`;
  const { user } = await auth.api.signUpEmail({ body: { name, email, password: "a-long-test-password" } });
  const member = await env.DB.prepare('SELECT "organizationId" FROM "member" WHERE "userId" = ?')
    .bind(user.id)
    .first<{ organizationId: string }>();
  if (!member) throw new Error("sign-up did not create a company");
  const token = await mintToken({ sub: user.id, [ORG_CLAIM]: member.organizationId });
  return { userId: user.id, orgId: member.organizationId, token };
}

/** Mints a token; tests override claims to make bad ones (wrong audience...). */
export async function mintToken(claims: Record<string, unknown>): Promise<string> {
  const { token } = await auth.api.signJWT({
    body: {
      payload: { iss: `${BASE}/api/auth`, aud: RESOURCE, azp: TEST_CLIENT, scope: "openid profile email offline_access", ...claims },
    },
  });
  return token;
}

let nextId = 1;

export function worker() {
  const main = exports.default;
  if (!main) throw new Error("src/index.ts has no default export");
  return main;
}

/** Raw POST to /mcp, for checking status codes. */
export function postMcp(method: string, params: Record<string, unknown>, token?: string, name?: string): Promise<Response> {
  return worker().fetch(RESOURCE, {
    method: "POST",
    headers: {
      // The handler checks Host to block DNS-rebinding attacks; a fetch
      // inside the test runtime doesn't send one, so we set it.
      Host: new URL(BASE).host,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": method,
      ...(name ? { "Mcp-Name": name } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params: { ...params, _meta: META } }),
  });
}

export async function rpc(user: TestUser, method: string, params: Record<string, unknown>, name?: string): Promise<unknown> {
  const response = await postMcp(method, params, user.token, name);
  if (response.status !== 200) throw new Error(`${method} returned HTTP ${response.status}: ${await response.text()}`);
  return await response.json();
}

export async function callTool(user: TestUser, name: string, args: Record<string, unknown>): Promise<Reply> {
  return (await rpc(user, "tools/call", { name, arguments: args }, name)) as Reply;
}

export const text = (reply: Reply) => reply.result?.content[0]?.text ?? "";
export const idFrom = (reply: Reply) => text(reply).match(/n_[0-9a-z]{17}/)?.[0] ?? "";
