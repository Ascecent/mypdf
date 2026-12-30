import type { GhostscriptApi } from "../workers/ghostscript.worker.ts";
import { callQpdf } from "./pdfCoreEngine.ts";
import type { PdfCompressionEngine } from "./types.ts";
import { copy, workerHost } from "./workerHost.ts";

const callGhostscript = workerHost<GhostscriptApi>(
  () =>
    new Worker(new URL("../workers/ghostscript.worker.ts", import.meta.url), { type: "module" }),
);

export const pdfCompressionEngine: PdfCompressionEngine = {
  compress(bytes, level, options = {}) {
    if (level === "lossless") {
      options.onProgress?.({ stage: "work" });
      return callQpdf((api) => api.compress(copy(bytes)), options);
    }
    const dpi = level === "balanced" ? 150 : 96;
    return callGhostscript((api) => api.compress(copy(bytes), dpi), options);
  },
};
