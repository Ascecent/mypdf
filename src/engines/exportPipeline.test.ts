import { describe, expect, it, vi } from "vite-plus/test";
import { exportPdf, type ExportProgress } from "./exportPipeline.ts";
import type { PdfCompressionEngine, PdfCoreEngine } from "./types.ts";

const assembled = new Uint8Array(100);
const core: PdfCoreEngine = {
  inspect: async () => ({ status: "ok", pageCount: 0 }),
  unlock: vi.fn(),
  assemble: async () => assembled,
};
const compressor = (size: number): PdfCompressionEngine => ({
  compress: vi.fn(async (_bytes, _level, options) => {
    options?.onProgress?.({ stage: "download", fraction: 0.5 });
    options?.onProgress?.({ stage: "work", fraction: 1 });
    return new Uint8Array(size);
  }),
});

describe("exportPdf", () => {
  it("skips compression when none is chosen", async () => {
    const compress = vi.fn();
    const result = await exportPdf({ core, compression: { compress } }, {}, [], "none", {
      onProgress() {},
    });
    expect(result.bytes).toBe(assembled);
    expect(compress).not.toHaveBeenCalled();
  });

  it("uses the compressed file and reports each step", async () => {
    const steps: ExportProgress[] = [];
    const result = await exportPdf({ core, compression: compressor(40) }, {}, [], "balanced", {
      onProgress: (p) => steps.push(p),
    });
    expect(result.bytes).toHaveLength(40);
    expect(result.assembledSize).toBe(100);
    expect(result.keptOriginal).toBe(false);
    expect(steps).toEqual([
      { step: "assemble" },
      { step: "compress" },
      { step: "download", fraction: 0.5 },
      { step: "compress", fraction: 1 },
    ]);
  });

  it.each([100, 150])("keeps the original when compression yields %i bytes", async (size) => {
    const result = await exportPdf({ core, compression: compressor(size) }, {}, [], "lossless", {
      onProgress() {},
    });
    expect(result.bytes).toBe(assembled);
    expect(result.keptOriginal).toBe(true);
  });

  it("rejects a compressed file that lost pages", async () => {
    const lossy: PdfCoreEngine = { ...core, inspect: async () => ({ status: "ok", pageCount: 5 }) };
    await expect(
      exportPdf({ core: lossy, compression: compressor(10) }, {}, [], "strong", {
        onProgress() {},
      }),
    ).rejects.toThrow("failed");
  });

  it("stops when cancelled", async () => {
    const controller = new AbortController();
    const compression: PdfCompressionEngine = {
      compress: async () => {
        controller.abort();
        return new Uint8Array(1);
      },
    };
    await expect(
      exportPdf({ core, compression }, {}, [], "strong", {
        signal: controller.signal,
        onProgress() {},
      }),
    ).rejects.toThrow("cancelled");
  });
});
