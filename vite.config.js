import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// One version source: package.json (kept in sync with tauri.conf.json / Cargo.toml by
// `npm run version:set`), shown in About, the welcome screen and the status bar.
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  clearScreen: false,
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: {
    port: 1420,
    strictPort: true,
    // Explicit IPv4: Node resolves "localhost" to ::1 and tauri dev then waits forever.
    host: host || "127.0.0.1",
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // WKWebView on macOS 12 ships Safari 15; WebView2 is Chromium-based.
    target: ["es2020", "safari15", "chrome100"],
    minify: true,
  },
});
