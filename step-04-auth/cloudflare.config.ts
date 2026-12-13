import { bindings, defineConfig } from "cf/config";

export default defineConfig({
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
		},
	},
});
