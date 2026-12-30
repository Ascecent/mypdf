import type { PageRef, SourceDoc } from "../types/workspace.ts";
import {
  EngineError,
  type CompressionLevel,
  type JobOptions,
  type PdfCompressionEngine,
  type PdfCoreEngine,
} from "./types.ts";

export type ExportProgress =
  | { step: "assemble" }
  | { step: "download" | "compress"; fraction?: number };

export type ExportResult = {
  bytes: Uint8Array;
  assembledSize: number;
  /** True when compression didn't shrink the file and was discarded. */
  keptOriginal: boolean;
};

export async function exportPdf(
  engines: { core: PdfCoreEngine; compression: PdfCompressionEngine },
  sources: Record<string, SourceDoc>,
  pages: PageRef[],
  level: CompressionLevel | "none",
  { signal, onProgress }: { signal?: AbortSignal; onProgress: (p: ExportProgress) => void },
): Promise<ExportResult> {
  onProgress({ step: "assemble" });
  const assembled = await engines.core.assemble(sources, pages, signal);
  if (signal?.aborted) throw new EngineError("cancelled");
  const plain = { bytes: assembled, assembledSize: assembled.length, keptOriginal: false };
  if (level === "none") return plain;

  onProgress({ step: "compress" });
  const report: JobOptions["onProgress"] = ({ stage, fraction }) =>
    onProgress({ step: stage === "download" ? "download" : "compress", fraction });
  const compressed = await engines.compression.compress(assembled, level, {
    signal,
    onProgress: report,
  });
  if (signal?.aborted) throw new EngineError("cancelled");
  if (compressed.length >= assembled.length) return { ...plain, keptOriginal: true };

  // Never hand back a compressed file that lost pages.
  const check = await engines.core.inspect(compressed, signal);
  if (signal?.aborted) throw new EngineError("cancelled");
  if (check.status === "password" || check.pageCount !== pages.length) {
    throw new EngineError("failed");
  }
  return { ...plain, bytes: compressed };
}
