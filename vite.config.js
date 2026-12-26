import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  clearScreen: false,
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
