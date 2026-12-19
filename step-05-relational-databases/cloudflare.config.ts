import { bindings, defineConfig } from "cf/config";

// A function of the mode: `cf dev` runs in "development", tests in "test",
// and `cf deploy` builds in "production". Only BETTER_AUTH_URL depends on it.
export default defineConfig(({ mode }) => ({
	worker: {
		name: "learn-mcp-step-05",
		// Today's date in UTC. Node.js compatibility is on by default from
		// 2026-08-04, so no nodejs_compat flag is needed.
		compatibilityDate: "2026-12-18",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			// TEMPORARY: step 04's notes namespace, kept only until the notes
			// tools are replaced by Neon sales data later in step 05. cf dev and
			// the tests use a local copy, so step 04's live notes are never
			// touched. Remove this binding before the first step 05 deploy.
			NOTES: bindings.kv({
				id: "c4ae89a6db3e48fe9d32fbbf82dc8d26",
			}),
			// D1 holds sign-in data only: users, sessions, OAuth clients and
			// companies (Better Auth's tables). Business data never goes here.
			// The id is not a secret.
			DB: bindings.d1({
				id: "3c86689c-659a-45f8-a27e-3cf483882bad",
			}),
			// The Worker's public URL: Better Auth's base URL and token issuer,
			// and (with /mcp) the token audience. Not a secret. The deployed
			// Worker uses its workers.dev URL; dev and tests use cf dev's URL.
			BETTER_AUTH_URL: bindings.text(
				mode === "production"
					? "https://learn-mcp-step-05.hammad-mcp.workers.dev"
					: "http://localhost:5173",
			),
			// Signs Better Auth's cookies and encrypts its keys. A secret: set
			// with `cf workers secrets update BETTER_AUTH_SECRET` for the
			// deployed Worker, and in the git-ignored .dev.vars locally.
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
}));
