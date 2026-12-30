import { cpSync, readdirSync, statSync } from "node:fs";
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

const pymupdfDir = "node_modules/@bentopdf/pymupdf-wasm/assets/";
// Files Pyodide fetches itself; scripts arrive through import().
const pymupdfSizes = Object.fromEntries(
  readdirSync(pymupdfDir)
    .filter((name) => !name.endsWith(".js"))
    .map((name) => [name, statSync(pymupdfDir + name).size]),
);

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "copy-licenses",
      apply: "build",
      writeBundle({ dir = "dist" }) {
        cpSync("LICENSE", `${dir}/LICENSE.txt`);
        cpSync("THIRD_PARTY_NOTICES.md", `${dir}/THIRD_PARTY_NOTICES.txt`);
      },
    },
    {
      // The preview server leaves the security headers off 304 responses, which
      // makes WebKit refuse to restart a worker after a cancelled job.
      name: "no-revalidation",
      configurePreviewServer(server) {
        server.middlewares.use((req, _res, next) => {
          delete req.headers["if-none-match"];
          delete req.headers["if-modified-since"];
          next();
        });
      },
    },
  ],
  server: { headers: devHeaders },
  preview: { headers: securityHeaders },
  worker: { format: "es" },
  // Worker imports are invisible to the dependency scan; discovering them late
  // reloads the page in the middle of a job.
  optimizeDeps: { include: ["pdfstudio", "pdfjs-dist", "@bentopdf/pymupdf-wasm"] },
  // Uncompressed sizes, so download progress is right even when served compressed.
  define: {
    __GHOSTSCRIPT_WASM_SIZE__: statSync("node_modules/@bentopdf/gs-wasm/assets/gs.wasm").size,
    __PYMUPDF_SIZES__: JSON.stringify(pymupdfSizes),
  },
  test: { include: ["src/**/*.test.ts"] },
  staged: {
    "*": "vp check --fix",
  },
  fmt: { ignorePatterns: ["public/engines/**", "test-results/**", "THIRD_PARTY_NOTICES.md"] },
  lint: {
    ignorePatterns: ["public/engines/**", "test-results/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
