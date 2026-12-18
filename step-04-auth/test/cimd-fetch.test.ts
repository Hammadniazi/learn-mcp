// Our Workers fetcher for Client ID Metadata Documents (src/cimd-fetch.ts).
// A fake "web server" stands in for the client's site, so no test touches
// the internet. Two layers: the fetcher on its own, then the fetcher inside
// Better Auth, to prove a redirected document really is refused.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createAuth } from "../src/auth-config";
import { CimdFetchError, createCimdFetch } from "../src/cimd-fetch";

const CLIENT_ID = "https://client.example.test/oauth/client.json";
const REDIRECT_URI = "https://client.example.test/callback";
const DOCUMENT = {
  client_id: CLIENT_ID,
  client_name: "Test client",
  redirect_uris: [REDIRECT_URI],
  token_endpoint_auth_method: "none",
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
};

/** A fake site that answers every request with `status`, and records what it got. */
function fakeSite(status: number) {
  const seen: RequestInit[] = [];
  const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(init ?? {});
    if (status >= 300 && status < 400 && status !== 304) {
      return new Response(null, { status, headers: { location: "https://attacker.example.test/evil.json" } });
    }
    if (status === 304) return new Response(null, { status: 304 });
    return Response.json(DOCUMENT, { status });
  }) as typeof fetch;
  return { fetcher, seen };
}

describe("createCimdFetch on its own", () => {
  for (const status of [301, 302, 303, 307, 308]) {
    it(`hands a ${status} back without following it`, async () => {
      const site = fakeSite(status);
      const res = await createCimdFetch(site.fetcher)(CLIENT_ID);
      expect(res.status).toBe(status);
      expect(site.seen).toHaveLength(1); // one request: the redirect was not followed
      expect(site.seen[0]?.redirect).toBe("manual");
    });
  }

  it("lets 304 Not Modified through, so a cached document can be revalidated", async () => {
    const site = fakeSite(304);
    const res = await createCimdFetch(site.fetcher)(CLIENT_ID, { headers: { "If-None-Match": '"v1"' } });
    expect(res.status).toBe(304);
  });

  it("refuses plain http", async () => {
    await expect(createCimdFetch(fakeSite(200).fetcher)("http://client.example.test/c.json")).rejects.toBeInstanceOf(CimdFetchError);
  });

  it.each(["https://localhost/c.json", "https://127.0.0.1/c.json", "https://10.0.0.5/c.json", "https://[::1]/c.json", "https://db.internal/c.json"])(
    "refuses an internal address: %s",
    async (url) => {
      await expect(createCimdFetch(fakeSite(200).fetcher)(url)).rejects.toMatchObject({ code: "ERR_CIMD_FORBIDDEN_HOST" });
    },
  );

  it("refuses methods other than GET and HEAD", async () => {
    await expect(createCimdFetch(fakeSite(200).fetcher)(CLIENT_ID, { method: "POST" })).rejects.toMatchObject({ code: "ERR_CIMD_FORBIDDEN_METHOD" });
  });

  it("reports a timeout with the code Better Auth looks for", async () => {
    const hanging = ((_i: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
    const controller = new AbortController();
    const pending = createCimdFetch(hanging)(CLIENT_ID, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "ERR_CIMD_REQUEST_ABORTED" });
  });
});

describe("the fetcher inside Better Auth", () => {
  function authorizeUrl(clientId = CLIENT_ID, redirectUri = REDIRECT_URI): string {
    const q = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "openid",
      state: "s",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      resource: `${env.BETTER_AUTH_URL}/mcp`,
    });
    return `${env.BETTER_AUTH_URL}/api/auth/oauth2/authorize?${q}`;
  }

  function authWith(fetcher: typeof fetch) {
    return createAuth({
      baseURL: env.BETTER_AUTH_URL,
      secret: env.BETTER_AUTH_SECRET,
      database: env.DB,
      fetchClientMetadataResource: createCimdFetch(fetcher),
    });
  }

  it("accepts a client whose document is served directly", async () => {
    const res = await authWith(fakeSite(200).fetcher).handler(new Request(authorizeUrl()));
    // Not signed in yet, so it sends the person to our login page.
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/login");
  });

  it("refuses a client whose document URL redirects elsewhere", async () => {
    // A client ID not seen before, so nothing is cached for it.
    const movedId = "https://moved.example.test/oauth/client.json";
    const res = await authWith(fakeSite(302).fetcher).handler(new Request(authorizeUrl(movedId, "https://moved.example.test/callback")));
    expect(res.headers.get("location") ?? "").not.toContain("/login");
    const body = (await res.json()) as { error?: string; error_description?: string };
    expect(body.error).toBe("invalid_client");
    expect(body.error_description).toContain("302");
  });
});
