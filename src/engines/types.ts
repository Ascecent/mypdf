import type { PageRef, SourceDoc } from "../types/workspace.ts";

export type PdfInspection =
  | { status: "ok"; pageCount: number }
  | { status: "password" }
  | { status: "restricted"; pageCount: number };

/** Document content that some exports can't keep. */
export type PdfFeatures = { bookmarks: boolean; attachments: boolean; forms: boolean };

export type EngineErrorCode = "corrupt" | "memory" | "cancelled" | "load" | "failed";

/** Errors carry a code only, so document details never leak into messages. */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode) {
    super(code);
    this.name = "EngineError";
    this.code = code;
  }
}

/** `fraction` runs from 0 to 1 and is absent when progress can't be measured. */
export type JobProgress = { stage: "download" | "work"; fraction?: number };
export type JobOptions = { signal?: AbortSignal; onProgress?: (progress: JobProgress) => void };

export interface PdfCoreEngine {
  inspect(bytes: Uint8Array, signal?: AbortSignal): Promise<PdfInspection>;
  features(bytes: Uint8Array): Promise<PdfFeatures>;
  /** Removes encryption. Resolves to null when the password is wrong. */
  unlock(bytes: Uint8Array, password: string, signal?: AbortSignal): Promise<Uint8Array | null>;
  assemble(
    sources: Record<string, SourceDoc>,
    pages: PageRef[],
    signal?: AbortSignal,
  ): Promise<Uint8Array>;
}

export type CompressionLevel = "lossless" | "balanced" | "strong";

export interface PdfCompressionEngine {
  compress(bytes: Uint8Array, level: CompressionLevel, options?: JobOptions): Promise<Uint8Array>;
}

export interface WordToPdfEngine {
  convert(bytes: Uint8Array, kind: "doc" | "docx", options?: JobOptions): Promise<Uint8Array>;
}

export interface PdfToWordEngine {
  /** Returns a .docx file. */
  convert(bytes: Uint8Array, options?: JobOptions): Promise<Uint8Array>;
}

export interface PdfRenderEngine {
  /** Draws a page into `canvas`, scaled to fit inside a `width` x `height` box. */
  render(
    source: SourceDoc,
    page: Pick<PageRef, "pageIndex" | "rotation">,
    canvas: HTMLCanvasElement,
    box: { width: number; height: number },
    signal: AbortSignal,
  ): Promise<void>;
}
