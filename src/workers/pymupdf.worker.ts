import "./muteConsole.ts";
import { PyMuPDF } from "@bentopdf/pymupdf-wasm";
import { expose } from "comlink";
import type { JobProgress } from "../engines/types.ts";
import { attempt, send } from "./shared.ts";

declare const __PYMUPDF_SIZES__: Record<string, number>;

const base = "/engines/pymupdf/";
const report = (progress: JobProgress) => postMessage({ progress });

// The library keeps its Python runtime private; it is needed to follow progress.
type Runtime = {
  globals: { set(name: string, value: unknown): void };
  runPython(code: string): void;
  FS: { unlink(path: string): void };
};

// pdf2docx reports its progress only through log messages.
const setup = `
import logging
from pdf2docx import Converter

class _Progress(logging.Handler):
    offset = 0.0
    def emit(self, record):
        text = str(record.msg)
        if "[3/4]" in text: self.offset = 0.0
        elif "[4/4]" in text: self.offset = 0.5
        elif text == '(%d/%d) Page %d':
            _report(self.offset + (record.args[0] - 1) / record.args[1] / 2)

_logger = logging.getLogger()
_logger.handlers = [_Progress()]
_logger.setLevel(logging.INFO)
`;

let engine: Promise<PyMuPDF> | undefined;
const realFetch = self.fetch.bind(self);

/**
 * Counts bytes as Pyodide downloads its files, and refuses anything else.
 * Pyodide can hang after a failed download, so `fail` is called on any error.
 */
function trackDownloads(fail: (error: unknown) => void) {
  const total = Object.values(__PYMUPDF_SIZES__).reduce((a, b) => a + b, 0);
  const received: Record<string, number> = {};
  let reported = 0;
  self.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, self.location.href);
    const name = url.pathname.slice(base.length);
    if (url.origin !== self.location.origin || !Object.hasOwn(__PYMUPDF_SIZES__, name)) {
      throw new TypeError("blocked");
    }
    let response: Response;
    try {
      response = await realFetch(url, init);
      if (!response.ok || !response.body) throw new Error("download failed");
    } catch (error) {
      fail(error);
      throw error;
    }
    received[name] = 0;
    const reader = response.body.getReader();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) return controller.close();
          received[name] += value.length;
          const sum = Object.values(received).reduce((x, y) => x + y, 0);
          if (sum - reported > total / 100 || sum >= total) {
            reported = sum;
            // The last stretch of startup can't be measured.
            report({ stage: "download", fraction: sum >= total ? undefined : sum / total });
          }
          controller.enqueue(value);
        } catch (error) {
          fail(error);
          controller.error(error);
        }
      },
      cancel: (reason) => reader.cancel(reason),
    });
    const type = response.headers.get("Content-Type") ?? "";
    return new Response(body, { headers: { "Content-Type": type } });
  };
}

const runtime = (pdf: PyMuPDF) => (pdf as unknown as { pyodide: Runtime }).pyodide;

function load() {
  engine ??= (async () => {
    report({ stage: "download", fraction: 0 });
    const failed = new Promise<never>((_, reject) => trackDownloads(reject));
    // An absolute URL keeps the dev server from rewriting the import of pyodide.js.
    const pdf = new PyMuPDF({ assetPath: self.location.origin + base });
    await Promise.race([pdf.load(), failed]);
    runtime(pdf).globals.set("_report", (fraction: number) => report({ stage: "work", fraction }));
    runtime(pdf).runPython(setup);
    self.fetch = () => Promise.reject(new TypeError("blocked"));
    return pdf;
  })().catch((error: unknown) => {
    engine = undefined;
    throw error;
  });
  return engine;
}

const api = {
  convert: (bytes: Uint8Array) =>
    attempt(load, "failed", async (pdf) => {
      report({ stage: "work", fraction: 0 });
      try {
        const docx = await pdf.pdfToDocx(new Blob([bytes as Uint8Array<ArrayBuffer>]));
        return send(new Uint8Array(await docx.arrayBuffer()));
      } catch (error) {
        // The library only cleans up after a successful conversion.
        const py = runtime(pdf);
        py.runPython(
          "if '_orig_to_raw_dict' in globals(): ImagesExtractor._to_raw_dict = _orig_to_raw_dict",
        );
        for (const path of ["/input.pdf", "/output.docx"]) {
          try {
            py.FS.unlink(path);
          } catch {
            // Not created.
          }
        }
        throw error;
      }
    }),
};

export type PyMuPdfApi = typeof api;
expose(api);
