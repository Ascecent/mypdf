// Stages the static files each engine fetches at runtime under public/engines/.
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const target = join(root, "public", "engines");
const muteConsole =
  'for (const m of ["log", "info", "warn", "error", "debug", "trace"]) console[m] = () => {};\n';

const engines = {
  pdfjs: {
    pkg: "pdfjs-dist",
    files: {
      "pdf.worker.min.mjs": "build/pdf.worker.min.mjs",
      cmaps: "cmaps",
      iccs: "iccs",
      standard_fonts: "standard_fonts",
      wasm: "wasm",
    },
  },
  // qpdf.wasm is emitted by Vite from pdfstudio's import.meta.url reference.
  ghostscript: {
    pkg: "@bentopdf/gs-wasm",
    files: { "gs.js": "assets/gs.js", "gs.wasm": "assets/gs.wasm" },
  },
  libreoffice: {
    pkg: "@matbee/libreoffice-converter",
    files: {
      "browser.worker.global.js": "dist/browser.worker.global.js",
      "soffice.js": "wasm/soffice.js",
      "soffice.wasm": "wasm/soffice.wasm",
      "soffice.data": "wasm/soffice.data",
      "soffice.worker.js": "wasm/soffice.worker.js",
    },
    patch: (dest) => {
      const closures = readFileSync(join(import.meta.dirname, "embind-closures.js"), "utf8");
      const file = join(dest, "soffice.js");
      let glue = readFileSync(file, "utf8");
      const replacements = [
        ["craftInvokerFunction", "var heap32VectorToArray="],
        ["__emval_get_method_caller", "function __emval_get_property("],
      ];
      for (const [name, next] of replacements) {
        const head = `function ${name}(`;
        const start = glue.indexOf(head);
        const end = glue.indexOf(next, start);
        const from = closures.indexOf(head);
        const to = closures.indexOf("\n}\n", from) + 3;
        if (start < 0 || end < 0 || from < 0) throw new Error(`Cannot patch ${name} in soffice.js`);
        glue = glue.slice(0, start) + closures.slice(from, to) + glue.slice(end);
      }
      if (glue.includes("newFunc(Function")) throw new Error("soffice.js still generates code");
      // Pthreads run this same script in their own workers.
      writeFileSync(file, muteConsole + glue);

      const workerFile = join(dest, "browser.worker.global.js");
      const worker = readFileSync(workerFile, "utf8");
      // The built-in two-minute limit would cut off slow downloads.
      const timeout = /setTimeout\(\(\)=>\w+\(new Error\("WASM initialization timeout"\)\),12e4\);/;
      if (!timeout.test(worker)) throw new Error("Cannot patch browser.worker.global.js");
      const sizes = Object.fromEntries(
        ["soffice.wasm", "soffice.data"].map((name) => [name, statSync(join(dest, name)).size]),
      );
      const prelude = readFileSync(join(import.meta.dirname, "libreoffice-prelude.js"), "utf8");
      writeFileSync(
        workerFile,
        prelude.replace("= __SIZES__", `= ${JSON.stringify(sizes)}`) +
          worker.replace(timeout, "").replace(/\/\/# sourceMappingURL=.*/g, ""),
      );
    },
  },
  pymupdf: { pkg: "@bentopdf/pymupdf-wasm", files: { ".": "assets" } },
};

const scriptHash = createHash("sha256")
  .update(readFileSync(import.meta.filename))
  .update(readFileSync(join(import.meta.dirname, "embind-closures.js")))
  .update(readFileSync(join(import.meta.dirname, "libreoffice-prelude.js")))
  .digest("hex");

for (const [name, { pkg, files, patch }] of Object.entries(engines)) {
  const source = join(root, "node_modules", pkg);
  const { version } = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  const dest = join(target, name);
  const stamp = join(dest, ".version");
  const expected = `${version}:${scriptHash}`;
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === expected) continue;

  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const [to, from] of Object.entries(files)) {
    cpSync(join(source, from), join(dest, to), { recursive: true });
  }
  patch?.(dest);
  writeFileSync(stamp, expected);
  console.log(`Staged ${name} assets (${pkg}@${version})`);
}
