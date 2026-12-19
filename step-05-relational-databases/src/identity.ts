// Who is calling? Turns a verified access token into an identity the tools
// can trust: user, company (tenant) and role.
//
// Where each part comes from, and why:
// - userId:  the token's `sub`, signed by our auth server.
// - orgId:   the company claim, set by the server at consent. Never from a
//            tool argument or a header the client controls.
// - role:    looked up in the membership table on EVERY request, not stored
//            in the token. So removing someone, or demoting an admin, takes
//            effect on their very next call, not when the token expires.

import type { JWTPayload } from "jose";
import { ORG_CLAIM } from "./auth-config";

export type Role = "admin" | "member";

export interface Caller {
  userId: string;
  orgId: string;
  role: Role;
  /** The AI app the token was issued to (its client ID URL). */
  clientId: string;
}

/** Why a valid token still isn't allowed in. */
export class ForbiddenError extends Error {
  readonly status = 403;
}

/**
 * Builds the Caller for this request. `db` is the D1 auth database, where
 * Better Auth keeps the `member` table (user, company, role).
 */
export async function resolveCaller(claims: JWTPayload, db: D1Database): Promise<Caller> {
  const userId = claims.sub;
  const orgId = claims[ORG_CLAIM];
  if (typeof userId !== "string" || userId === "" || typeof orgId !== "string" || orgId === "") {
    throw new ForbiddenError("This token doesn't say which user and company it is for. Reconnect the app to sign in again.");
  }

  const row = await db
    .prepare('SELECT role FROM "member" WHERE "userId" = ? AND "organizationId" = ? LIMIT 1')
    .bind(userId, orgId)
    .first<{ role: string }>();
  if (!row) {
    // Signed in, but no longer in that company (removed since connecting).
    throw new ForbiddenError("You're no longer a member of this company. Ask its admin to add you again, then reconnect.");
  }

  // Better Auth also knows an "owner" role; we treat it as admin. Anything
  // unexpected gets the least rights.
  const role: Role = row.role === "admin" || row.role === "owner" ? "admin" : "member";
  const clientId = typeof claims.azp === "string" ? claims.azp : typeof claims.client_id === "string" ? claims.client_id : "unknown";
  return { userId, orgId, role, clientId };
}
