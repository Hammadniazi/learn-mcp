// cf builds the Worker with Cloudflare's Vite plugin. Version 2 reads
// cloudflare.config.ts by itself, so there is no configPath here.
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [cloudflare()],
});
