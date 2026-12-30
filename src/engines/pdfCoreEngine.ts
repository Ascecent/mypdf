import type { QpdfApi } from "../workers/qpdf.worker.ts";
import type { AssemblePage } from "../workers/qpdf.ts";
import type { PdfCoreEngine } from "./types.ts";
import { copy, workerHost } from "./workerHost.ts";

export const callQpdf = workerHost<QpdfApi>(
  () => new Worker(new URL("../workers/qpdf.worker.ts", import.meta.url), { type: "module" }),
);

export const pdfCoreEngine: PdfCoreEngine = {
  inspect: (bytes, signal) => callQpdf((api) => api.inspect(copy(bytes)), { signal }),

  features: (bytes) => callQpdf((api) => api.features(copy(bytes))),

  unlock: (bytes, password, signal) =>
    callQpdf((api) => api.unlock(copy(bytes), password), { signal }),

  assemble(sources, pages, signal) {
    const ids = [...new Set(pages.map((p) => p.sourceId))];
    const plan: AssemblePage[] = pages.map((p) => ({
      source: ids.indexOf(p.sourceId),
      pageIndex: p.pageIndex,
      rotation: p.rotation,
    }));
    return callQpdf(
      (api) =>
        api.assemble(
          ids.map((id) => copy(sources[id].bytes)),
          plan,
        ),
      {
        signal,
      },
    );
  },
};
