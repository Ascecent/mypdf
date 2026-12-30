import type { PageRef, SourceDoc } from "../types/workspace.ts";
import {
  EngineError,
  type CompressionLevel,
  type JobOptions,
  type PdfCompressionEngine,
  type PdfCoreEngine,
  type PdfFeatures,
  type PdfToWordEngine,
} from "./types.ts";

export type ExportProgress =
  | { step: "assemble" }
  | { step: "download" | "compress" | "convert"; fraction?: number };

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

/** Word output is built from the uncompressed pages. */
export async function exportWord(
  engines: { core: PdfCoreEngine; word: PdfToWordEngine },
  sources: Record<string, SourceDoc>,
  pages: PageRef[],
  { signal, onProgress }: { signal?: AbortSignal; onProgress: (p: ExportProgress) => void },
): Promise<ExportResult> {
  onProgress({ step: "assemble" });
  const assembled = await engines.core.assemble(sources, pages, signal);
  if (signal?.aborted) throw new EngineError("cancelled");

  onProgress({ step: "convert" });
  const bytes = await engines.word.convert(assembled, {
    signal,
    onProgress: ({ stage, fraction }) =>
      onProgress({ step: stage === "download" ? "download" : "convert", fraction }),
  });
  if (signal?.aborted) throw new EngineError("cancelled");
  return { bytes, assembledSize: assembled.length, keptOriginal: false };
}

/** Describes what a PDF export will lose, given the features of each source file. */
export function exportLosses(sources: PdfFeatures[], level: CompressionLevel | "none") {
  const losses: string[] = [];
  if (sources.length > 1) {
    const dropped = [
      sources.some((s) => s.bookmarks) && "bookmarks",
      sources.some((s) => s.attachments) && "attached files",
    ].filter(Boolean);
    if (dropped.length) {
      const what = dropped.join(" and ");
      losses.push(
        `${what[0].toUpperCase()}${what.slice(1)} won't be kept when files are combined.`,
      );
    }
  }
  if ((level === "balanced" || level === "strong") && sources.some((s) => s.forms)) {
    losses.push(
      "Form fields will keep their content but can no longer be filled in. Choose Lossless to keep them editable.",
    );
  }
  return losses;
}
