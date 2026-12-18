// Used ONLY by Better Auth's CLI (`npx auth generate`) to write the D1 schema.
// The CLI runs in Node, where D1 and the cloudflare:workers env don't exist,
// so this builds the same configuration as the Worker (src/auth-config.ts)
// on a throwaway in-memory SQLite database. D1 is SQLite, so the generated
// SQL fits D1. Nothing here runs in the Worker or touches a real database.
import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./src/auth-config";

export const auth = createAuth({
  baseURL: "http://localhost:5173",
  secret: "cli-only-placeholder-not-a-real-secret-0000",
  database: new DatabaseSync(":memory:"),
  fetchClientMetadataResource: () => Promise.reject(new Error("not used by the CLI")),
});
