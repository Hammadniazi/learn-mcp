import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		// Today's date in UTC. Node.js compatibility is on by default from
		// 2026-08-04, so no nodejs_compat flag is needed.
		compatibilityDate: "2026-12-12",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			// Workers KV holds the notes, so every copy of the Worker sees the
			// same data. Step 03 has its own namespace, learn-mcp-step-03-notes,
			// so step 02's live notes are never touched. The id is not a secret.
			NOTES: bindings.kv({
				id: "e543f09c917f455ba22ae830d30bdc04",
			}),
		},
	},
});
