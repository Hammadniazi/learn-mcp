// Two groups of tests:
// - "worker" runs inside the real Workers runtime (workerd), reading the same
//   cloudflare.config.ts as `npm run dev`, so tests see what production sees.
// - "node" tests the migration runner, which is a Node script.
// Both use a throwaway database on a local Postgres (test/test-database.ts).
import { randomUUID } from "node:crypto";
import { builtinModules } from "node:module";
import { userInfo } from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

// Set TEST_POSTGRES_SERVER if your local Postgres needs another address. It
// must be a server where the tests may create and drop databases, not Neon.
process.env.TEST_POSTGRES_SERVER ??= `postgres://${userInfo().username}@127.0.0.1:5432/postgres`;
if (!process.env.TEST_DATABASE_URL) {
  const testUrl = new URL(process.env.TEST_POSTGRES_SERVER);
  testUrl.pathname = `/learn_mcp_step_05_test_${randomUUID().slice(0, 8)}`;
  process.env.TEST_DATABASE_URL = testUrl.href;
}

export default defineConfig(async () => {
  // The auth tables come from the same files we apply to the real D1.
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    test: {
      globalSetup: ["./test/test-database.ts"],
      projects: [
        {
          plugins: [
            cloudflareTest({
              config: true,
              miniflare: {
                bindings: {
                  TEST_MIGRATIONS: migrations,
                  // Tests never read .dev.vars; these values only serve tests.
                  BETTER_AUTH_SECRET: "test-only-secret-not-used-anywhere-else-0000",
                  DATABASE_URL: process.env.TEST_DATABASE_URL!,
                },
              },
            }),
          ],
          test: {
            name: "worker",
            include: ["test/*.test.ts"],
            setupFiles: ["./test/apply-migrations.ts"],
            // pg picks its Cloudflare socket code through package.json
            // conditions that only a bundler reads, so bundle it here, as
            // the real build does. Built-in modules come from the runtime.
            deps: {
              optimizer: {
                ssr: {
                  enabled: true,
                  include: ["pg"],
                  rolldownOptions: { external: [...builtinModules, /^node:/, /^cloudflare:/] },
                },
              },
            },
          },
        },
        { test: { name: "node", include: ["test/node/*.test.ts"], environment: "node" } },
      ],
    },
  };
});
