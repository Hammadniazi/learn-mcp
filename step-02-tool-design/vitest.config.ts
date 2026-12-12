// Runs the tests inside the real Workers runtime (workerd), using the same
// wrangler.jsonc as `npm run dev`, so tests see what production sees.
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
});
