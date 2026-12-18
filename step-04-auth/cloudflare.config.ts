import { bindings, defineConfig } from "cf/config";

// A function of the mode: `cf dev` runs in "development", tests in "test",
// and `cf deploy` builds in "production". Only BETTER_AUTH_URL depends on it.
export default defineConfig(({ mode }) => ({
	worker: {
		name: "learn-mcp-step-04",
		// Today's date in UTC. Node.js compatibility is on by default from
		// 2026-08-04, so no nodejs_compat flag is needed.
		compatibilityDate: "2026-12-13",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			// Workers KV holds the notes, so every copy of the Worker sees the
			// same data. Step 04 has its own namespace, learn-mcp-step-04-notes,
			// so step 03's live notes are never touched. The id is not a secret.
			NOTES: bindings.kv({
				id: "c4ae89a6db3e48fe9d32fbbf82dc8d26",
			}),
			// D1 holds sign-in data only: users, sessions, OAuth clients and
			// companies (Better Auth's tables). Business data never goes here.
			// The id is not a secret.
			DB: bindings.d1({
				id: "7e46eb4a-3ba8-4d5b-b3a9-9025ab40fc13",
			}),
			// The Worker's public URL: Better Auth's base URL and token issuer,
			// and (with /mcp) the token audience. Not a secret. The deployed
			// Worker uses its workers.dev URL; dev and tests use cf dev's URL.
			BETTER_AUTH_URL: bindings.text(
				mode === "production"
					? "https://learn-mcp-step-04.hammad-mcp.workers.dev"
					: "http://localhost:5173",
			),
			// Signs Better Auth's cookies and encrypts its keys. A secret: set
			// with `cf workers secrets update BETTER_AUTH_SECRET` for the
			// deployed Worker, and in the git-ignored .dev.vars locally.
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
}));
