// Runs the tests inside the real Workers runtime (workerd), reading the same
// cloudflare.config.ts as `npm run dev`, so tests see what production sees.
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [cloudflareTest({ config: true })],
});
