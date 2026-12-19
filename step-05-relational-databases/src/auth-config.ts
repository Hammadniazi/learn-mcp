// Better Auth's configuration, in one place.
//
// This file builds the auth instance from plain inputs and imports nothing
// from the Workers runtime, so two places can share it:
//   - src/auth.ts (the Worker) passes the D1 binding and secrets from env;
//   - auth.cli.ts (Better Auth's CLI, running in Node) passes a throwaway
//     in-memory SQLite database, just to generate the schema for D1.
// Both get exactly the same plugins, so the tables always match the code.

import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";

/**
 * The access-token claim that carries the company (tenant) the user chose
 * when they connected. Custom claims need a namespaced name so they can
 * never clash with standard ones such as `sub` or `aud`.
 */
export const ORG_CLAIM = "urn:learn-mcp:org_id";

export interface AuthConfigInput {
  /** Public URL of this Worker, e.g. https://learn-mcp-step-05.<sub>.workers.dev */
  baseURL: string;
  /** Signs cookies and encrypts private keys. From .dev.vars or a Worker secret. */
  secret: string;
  /** D1 in the Worker; an in-memory SQLite database for the CLI. */
  database: BetterAuthOptions["database"];
  /** How to fetch Client ID Metadata Documents (see src/cimd-fetch.ts). */
  fetchClientMetadataResource: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

export function createAuth(input: AuthConfigInput) {
  // Set just below. The consent hook needs the database, and it only runs
  // during a request, long after this function has returned.
  let self: { $context: Promise<{ adapter: { findMany: <T>(q: { model: string; where: { field: string; value: string }[] }) => Promise<T[]> } }> };

  /**
   * The company a new connection is for: the session's active company if
   * the user is still a member of it, otherwise their first company.
   * Checked in the membership table, so a stale session can't pick a
   * company the user has left.
   */
  async function companyForConsent(userId: string, activeOrgId: unknown): Promise<string> {
    const { adapter } = await self.$context;
    const memberships = await adapter.findMany<{ organizationId: string }>({
      model: "member",
      where: [{ field: "userId", value: userId }],
    });
    const chosen = memberships.find((m) => m.organizationId === activeOrgId) ?? memberships[0];
    if (!chosen) throw new Error("This user doesn't belong to any company.");
    return chosen.organizationId;
  }

  const auth = betterAuth({
    // Where Better Auth lives. Its routes are under /api/auth (the default
    // basePath), and this URL is also the token issuer.
    baseURL: input.baseURL,
    secret: input.secret,
    database: input.database,

    // Sign-in method chosen for this step: email and password. Nothing to
    // set up outside the Worker, and easy to make two test users.
    emailAndPassword: { enabled: true },

    // Slow down password guessing. Better Auth turns rate limiting on only
    // when it detects "production", which it can't on Workers, so we turn it
    // on ourselves. "database" keeps the counters in D1: memory would give
    // every copy of the Worker its own counters, so an attacker spread over
    // many copies would barely be slowed (and memory doesn't survive between
    // requests anyway). The client's IP comes from Cloudflare's own header,
    // which the client can't forge.
    rateLimit: { enabled: true, storage: "database" },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },

    // The JWT plugin's own /token endpoint isn't needed: MCP clients get
    // their tokens from the OAuth endpoint /oauth2/token instead.
    disabledPaths: ["/token"],

    databaseHooks: {
      user: {
        create: {
          // Every user belongs to a company. On a first sign-up we create a
          // personal company and make the new user its admin, so the tenant
          // and the role exist before the first tool call.
          after: async (user, ctx) => {
            const adapter = ctx?.context.adapter;
            if (!adapter) return;
            const now = new Date();
            const org = await adapter.create<{ name: string; slug: string; createdAt: Date }, { id: string }>({
              model: "organization",
              data: { name: `${user.name || "My"} company`, slug: `personal-${user.id.toLowerCase()}`, createdAt: now },
            });
            await adapter.create({
              model: "member",
              data: { organizationId: org.id, userId: user.id, role: "admin", createdAt: now },
            });
          },
        },
      },
      session: {
        create: {
          // A new session starts in the user's company, so the OAuth flow
          // below knows which company the connection is for.
          before: async (session, ctx) => {
            const adapter = ctx?.context.adapter;
            if (!adapter || session.activeOrganizationId) return;
            const membership = await adapter.findOne<{ organizationId: string }>({
              model: "member",
              where: [{ field: "userId", value: session.userId }],
            });
            if (!membership) return;
            return { data: { ...session, activeOrganizationId: membership.organizationId } };
          },
        },
      },
    },

    plugins: [
      // Companies (tenants), their members and roles. Better Auth's default
      // roles are owner, admin and member; this bootcamp uses admin and
      // member, so whoever creates a company becomes its admin.
      organization({ creatorRole: "admin" }),

      // Signs access tokens as JWTs, so /mcp can check them with a public
      // key instead of asking the database on every request. The header
      // option stops the plugin adding a JWT to ordinary session responses.
      jwt({ disableSettingJwtHeader: true }),

      // The OAuth 2.1 authorization server for MCP (it IS the OAuth
      // provider, so we don't add oauthProvider() as well).
      mcp({
        // Our own pages, served by the Worker (src/pages.ts).
        loginPage: "/login",
        consentPage: "/consent",
        // The MCP endpoint this server protects. Tokens are issued for this
        // audience only, and /mcp refuses tokens issued for anything else.
        resource: `${input.baseURL}/mcp`,
        // Dynamic Client Registration stays OFF (the default). The spec
        // deprecates it; Claude and ChatGPT both use CIMD (below).
        // Tie each consent to a company the user really belongs to, and
        // refuse to issue a token with no company. With one company per user
        // there's nothing to pick, so we never show a picker page
        // (shouldRedirect: false); "page" is required but unused.
        postLogin: {
          page: "/login",
          shouldRedirect: () => false,
          consentReferenceId: ({ user, session }) => companyForConsent(user.id, session.activeOrganizationId),
        },
        // Put the chosen company into the access token, where /mcp reads it.
        // It comes from the server-side consent, never from the client.
        customAccessTokenClaims: ({ referenceId }) => ({ [ORG_CLAIM]: referenceId }),
      }),

      // Client ID Metadata Documents: an AI app's client_id is a URL to a
      // JSON file describing it, which we fetch and check. The MCP profile
      // adds the spec's required fields (client_name, redirect_uris).
      cimd({
        fetchClientMetadataResource: input.fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  });
  self = auth as unknown as typeof self;
  return auth;
}

export type Auth = ReturnType<typeof createAuth>;
