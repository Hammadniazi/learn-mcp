// Runs the tests inside the real Workers runtime (workerd), reading the same
// cloudflare.config.ts as `npm run dev`, so tests see what production sees.
// The auth tables come from the same migration files we apply to D1, so the
// tests' local D1 always has exactly the production schema.
import path from "node:path";
import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(__dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        config: true,
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Tests never read .dev.vars; this placeholder only signs test data.
            BETTER_AUTH_SECRET: "test-only-secret-not-used-anywhere-else-0000",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"] },
  };
});
