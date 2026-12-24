import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Lists the built files in the service worker, so the whole app opens without a network. */
const precache = (): Plugin => ({
  name: "precache",
  apply: "build",
  closeBundle() {
    const files = readdirSync(at("./dist/web/assets")).map((f) => `/assets/${f}`).sort();
    const html = readFileSync(at("./dist/web/index.html"), "utf8");
    const version = createHash("sha256").update(files.join() + html).digest("hex").slice(0, 12);
    const sw = readFileSync(at("./web/public/sw.js"), "utf8");
    writeFileSync(at("./dist/web/sw.js"), sw
      .replace("/*__ASSETS__*/", files.map((f) => JSON.stringify(f)).join(", "))
      .replace("/*__VERSION__*/", version));
  },
});

export default defineConfig({
  root: "web",
  plugins: [react(), precache()],
  resolve: { alias: { "@shared": at("./shared") } },
  build: { outDir: "../dist/web", emptyOutDir: true },
  server: { port: 5173, proxy: { "/api": "http://localhost:3000" } },
  test: { root: ".", include: ["server/test/**/*.test.ts"], testTimeout: 30000, hookTimeout: 60000 },
});
