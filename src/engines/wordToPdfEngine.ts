import { isOutOfMemory } from "../workers/shared.ts";
import {
  EngineError,
  type EngineErrorCode,
  type JobOptions,
  type JobProgress,
  type WordToPdfEngine,
} from "./types.ts";

// LibreOffice needs a classic worker and speaks its own message protocol, so
// it is driven directly here. Its bundled client can't be cancelled mid-job.
const base = "/engines/libreoffice/";

type Reply = {
  type: "loaded" | "ready" | "progress" | "download" | "result" | "error";
  data?: Uint8Array;
  error?: string;
  fraction?: number;
  progress?: { percent: number };
};

type Host = {
  ready: Promise<void>;
  request: (message: object, transfer?: Transferable[]) => Promise<Reply>;
  stop: (code: EngineErrorCode) => void;
  onProgress?: (progress: JobProgress) => void;
};

let host: Host | undefined;

function start(): Host {
  const worker = new Worker(`${base}browser.worker.global.js`);
  let loading = true;
  let pending: { resolve: (reply: Reply) => void; reject: (error: EngineError) => void };

  const current: Host = {
    ready: new Promise<void>((resolve, reject) => {
      pending = { resolve: () => resolve(), reject };
    })
      .then(() =>
        current.request({
          type: "init",
          sofficeJs: `${base}soffice.js`,
          sofficeWasm: `${base}soffice.wasm`,
          sofficeData: `${base}soffice.data`,
          sofficeWorkerJs: `${base}soffice.worker.js`,
        }),
      )
      .then(() => {
        loading = false;
      }),
    request(message, transfer = []) {
      return new Promise((resolve, reject) => {
        pending = { resolve, reject };
        worker.postMessage({ id: 1, ...message }, transfer);
      });
    },
    stop(code) {
      worker.terminate();
      if (host === current) host = undefined;
      pending.reject(new EngineError(code));
    },
  };

  worker.onerror = (event) => {
    event.preventDefault();
    current.stop(isOutOfMemory(event.message) ? "memory" : loading ? "load" : "failed");
  };
  worker.onmessage = ({ data: reply }: MessageEvent<Reply>) => {
    if (reply.type === "download") {
      // The last stretch of startup can't be measured.
      const done = reply.fraction === 1;
      current.onProgress?.({ stage: "download", fraction: done ? undefined : reply.fraction });
    } else if (reply.type === "progress") {
      if (!loading && reply.progress) {
        current.onProgress?.({ stage: "work", fraction: reply.progress.percent / 100 });
      }
    } else if (reply.type === "error") {
      if (isOutOfMemory(reply.error)) current.stop("memory");
      else if (loading) current.stop("load");
      else pending.reject(new EngineError("corrupt"));
    } else pending.resolve(reply);
  };
  return current;
}

export const wordToPdfEngine: WordToPdfEngine = {
  async convert(bytes, kind, { signal, onProgress }: JobOptions = {}) {
    if (signal?.aborted) throw new EngineError("cancelled");
    if (!host) {
      host = start();
      onProgress?.({ stage: "download", fraction: 0 });
    }
    const current = host;
    current.onProgress = onProgress;
    const onAbort = () => current.stop("cancelled");
    signal?.addEventListener("abort", onAbort);
    try {
      await current.ready;
      if (signal?.aborted) throw new EngineError("cancelled");
      onProgress?.({ stage: "work", fraction: 0 });
      const copy = bytes.slice();
      const reply = await current.request(
        { type: "convert", inputData: copy, inputExt: kind, outputFormat: "pdf" },
        [copy.buffer],
      );
      if (!reply.data?.length) throw new EngineError("corrupt");
      return reply.data;
    } finally {
      current.onProgress = undefined;
      signal?.removeEventListener("abort", onAbort);
    }
  },
};
