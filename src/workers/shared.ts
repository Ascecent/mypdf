import { transfer } from "comlink";
import type { EngineErrorCode } from "../engines/types.ts";

export type WorkerResult<T> = { ok: true; value: T } | { ok: false; code: EngineErrorCode };

export async function attempt<E, T>(
  load: () => Promise<E>,
  fallback: EngineErrorCode,
  run: (engine: E) => Promise<T>,
): Promise<WorkerResult<T>> {
  let engine: E;
  try {
    engine = await load();
  } catch {
    return { ok: false, code: "load" };
  }
  try {
    return { ok: true, value: await run(engine) };
  } catch (error) {
    const text = error instanceof Error ? `${error.name} ${error.message}` : "";
    const memory = /out of memory|bad_alloc|Cannot enlarge memory|Array buffer allocation/i.test(
      text,
    );
    return { ok: false, code: memory ? "memory" : fallback };
  }
}

export function send<T extends Uint8Array | null>(bytes: T): T {
  return bytes ? transfer(bytes, [bytes.buffer as ArrayBuffer]) : bytes;
}

/** Downloads a file, reporting progress. `size` is the uncompressed length. */
export async function download(
  url: string,
  size: number,
  onProgress: (fraction: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error("download failed");
  const bytes = new Uint8Array(size);
  const reader = response.body.getReader();
  let received = 0;
  let reported = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes.set(value, received);
    received += value.length;
    if (received - reported > size / 100 || received === size) {
      reported = received;
      onProgress(received / size);
    }
  }
  if (received !== size) throw new Error("download incomplete");
  return bytes;
}
