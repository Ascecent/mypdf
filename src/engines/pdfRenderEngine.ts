import type { PDFDocumentProxy, PDFWorker } from "pdfjs-dist";
import type { SourceDoc } from "../types/workspace.ts";
import { EngineError, type PdfRenderEngine } from "./types.ts";

const CACHE_LIMIT = 120;
const THUMBNAIL_MAX = 600;

let library: Promise<{ pdfjs: typeof import("pdfjs-dist"); worker: PDFWorker }> | undefined;
const documents = new Map<string, Promise<PDFDocumentProxy>>();
const cache = new Map<string, ImageBitmap>();

function load() {
  library ??= import("pdfjs-dist").then(
    (pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = "/engines/pdfjs/pdf.worker.min.mjs";
      return { pdfjs, worker: pdfjs.PDFWorker.create({ verbosity: 0 }) };
    },
    () => {
      library = undefined;
      throw new EngineError("load");
    },
  );
  return library;
}

function open(source: SourceDoc) {
  let doc = documents.get(source.id);
  if (!doc) {
    doc = load().then(
      ({ pdfjs, worker }) =>
        pdfjs.getDocument({
          data: source.bytes.slice(),
          worker,
          cMapUrl: "/engines/pdfjs/cmaps/",
          iccUrl: "/engines/pdfjs/iccs/",
          standardFontDataUrl: "/engines/pdfjs/standard_fonts/",
          wasmUrl: "/engines/pdfjs/wasm/",
          verbosity: 0,
        }).promise,
    );
    documents.set(source.id, doc);
  }
  return doc;
}

function paint(canvas: HTMLCanvasElement, image: ImageBitmap | HTMLCanvasElement) {
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext("2d")?.drawImage(image, 0, 0);
}

export const pdfRenderEngine: PdfRenderEngine = {
  async render(source, { pageIndex, rotation }, canvas, box, signal) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(box.width * ratio);
    const height = Math.round(box.height * ratio);
    const key = `${source.id}:${pageIndex}:${rotation}:${width}x${height}`;

    const cached = cache.get(key);
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      paint(canvas, cached);
      return;
    }

    const doc = await open(source);
    const page = await doc.getPage(pageIndex + 1);
    signal.throwIfAborted();

    const angle = (page.rotate + rotation) % 360;
    const base = page.getViewport({ scale: 1, rotation: angle });
    const scale = Math.min(width / base.width, height / base.height);
    const viewport = page.getViewport({ scale, rotation: angle });

    const scratch = document.createElement("canvas");
    scratch.width = Math.max(1, Math.floor(viewport.width));
    scratch.height = Math.max(1, Math.floor(viewport.height));
    const task = page.render({ canvas: scratch, viewport });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel);
    try {
      await task.promise;
      signal.throwIfAborted();
      paint(canvas, scratch);
      if (Math.max(width, height) <= THUMBNAIL_MAX) {
        const bitmap = await createImageBitmap(scratch);
        cache.get(key)?.close();
        cache.set(key, bitmap);
        if (cache.size > CACHE_LIMIT) {
          const [oldest, image] = cache.entries().next().value!;
          image.close();
          cache.delete(oldest);
        }
      }
    } finally {
      signal.removeEventListener("abort", cancel);
      scratch.width = scratch.height = 0;
      page.cleanup();
    }
  },
};
