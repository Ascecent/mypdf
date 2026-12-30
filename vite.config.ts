import { statSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Content-Security-Policy": csp,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

// The dev server needs an inline React refresh preamble and injected styles.
// The strict policy is what the production build (preview) is tested against.
const devHeaders = {
  ...securityHeaders,
  "Content-Security-Policy": csp
    .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
    .concat("; style-src 'self' 'unsafe-inline'"),
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { headers: devHeaders },
  preview: { headers: securityHeaders },
  worker: { format: "es" },
  // Worker imports are invisible to the dependency scan; discovering them late
  // reloads the page in the middle of a job.
  optimizeDeps: { include: ["pdfstudio", "pdfjs-dist"] },
  // Uncompressed size, so download progress is right even when served compressed.
  define: {
    __GHOSTSCRIPT_WASM_SIZE__: statSync("node_modules/@bentopdf/gs-wasm/assets/gs.wasm").size,
  },
  test: { include: ["src/**/*.test.ts"] },
  staged: {
    "*": "vp check --fix",
  },
  fmt: { ignorePatterns: ["public/engines/**", "test-results/**"] },
  lint: {
    ignorePatterns: ["public/engines/**", "test-results/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
