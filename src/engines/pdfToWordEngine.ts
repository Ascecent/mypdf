import type { PyMuPdfApi } from "../workers/pymupdf.worker.ts";
import type { PdfToWordEngine } from "./types.ts";
import { copy, workerHost } from "./workerHost.ts";

const callPyMuPdf = workerHost<PyMuPdfApi>(
  () => new Worker(new URL("../workers/pymupdf.worker.ts", import.meta.url), { type: "module" }),
);

export const pdfToWordEngine: PdfToWordEngine = {
  convert: (bytes, options) => callPyMuPdf((api) => api.convert(copy(bytes)), options),
};
