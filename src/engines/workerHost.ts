import { transfer, wrap, type Remote } from "comlink";
import { isOutOfMemory, type WorkerResult } from "../workers/shared.ts";
import { EngineError, type JobOptions, type JobProgress } from "./types.ts";

/** Hands a copy to the worker so the workspace keeps its own buffer. */
export function copy(bytes: Uint8Array) {
  const duplicate = bytes.slice();
  return transfer(duplicate, [duplicate.buffer]);
}

type Host<A> = {
  api: Remote<A>;
  stop: (error: EngineError) => void;
  crashed: Promise<never>;
  onProgress?: (progress: JobProgress) => void;
};

/** Starts a worker on first use. Aborting a call terminates the worker. */
export function workerHost<A>(create: () => Worker) {
  let host: Host<A> | undefined;

  function start(): Host<A> {
    const worker = create();
    let fail!: (error: EngineError) => void;
    const crashed = new Promise<never>((_, reject) => (fail = reject));
    crashed.catch(() => {});
    const current: Host<A> = {
      api: wrap<A>(worker),
      crashed,
      stop(error) {
        worker.terminate();
        if (host === current) host = undefined;
        fail(error);
      },
    };
    worker.addEventListener("error", (event) => {
      event.preventDefault();
      current.stop(new EngineError(isOutOfMemory(event.message) ? "memory" : "failed"));
    });
    worker.addEventListener("message", (event: MessageEvent<{ progress?: JobProgress }>) => {
      if (event.data.progress) current.onProgress?.(event.data.progress);
    });
    return current;
  }

  return async function call<T>(
    run: (api: Remote<A>) => Promise<WorkerResult<T>>,
    { signal, onProgress }: JobOptions = {},
  ): Promise<T> {
    if (signal?.aborted) throw new EngineError("cancelled");
    host ??= start();
    const current = host;
    current.onProgress = onProgress;
    const onAbort = () => current.stop(new EngineError("cancelled"));
    signal?.addEventListener("abort", onAbort);
    try {
      const result = await Promise.race([run(current.api), current.crashed]);
      if (!result.ok) {
        // Start over with a fresh worker next time.
        if (result.code === "memory" || result.code === "load") {
          current.stop(new EngineError(result.code));
        }
        throw new EngineError(result.code);
      }
      return result.value;
    } finally {
      current.onProgress = undefined;
      signal?.removeEventListener("abort", onAbort);
    }
  };
}
