// The Worker's Better Auth instance, created ONCE when the Worker starts.
//
// `env` from cloudflare:workers gives the bindings and secrets at module
// level, so we don't rebuild Better Auth on every request. The instance
// holds configuration only, never request data, so sharing it is safe.

import { env } from "cloudflare:workers";
import { createAuth } from "./auth-config";
import { createCimdFetch } from "./cimd-fetch";

export const auth = createAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: env.DB,
  fetchClientMetadataResource: createCimdFetch(),
});
