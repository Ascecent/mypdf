import "./muteConsole.ts";
import { expose } from "comlink";
import type { JobProgress } from "../engines/types.ts";
import { downsample, type GhostscriptFactory } from "./ghostscript.ts";
import { attempt, download, send } from "./shared.ts";

declare const __GHOSTSCRIPT_WASM_SIZE__: number;

const base = "/engines/ghostscript/";
const report = (progress: JobProgress) => postMessage({ progress });

let engine: Promise<{ factory: GhostscriptFactory; compiled: WebAssembly.Module }> | undefined;

function load() {
  engine ??= (async () => {
    report({ stage: "download", fraction: 0 });
    const url = `${base}gs.js`;
    const { default: factory } = (await import(/* @vite-ignore */ url)) as {
      default: GhostscriptFactory;
    };
    const wasm = await download(`${base}gs.wasm`, __GHOSTSCRIPT_WASM_SIZE__, (fraction) =>
      report({ stage: "download", fraction }),
    );
    return { factory, compiled: await WebAssembly.compile(wasm) };
  })().catch((error: unknown) => {
    engine = undefined;
    throw error;
  });
  return engine;
}

const api = {
  compress: (bytes: Uint8Array, dpi: number) =>
    attempt(load, "failed", async ({ factory, compiled }) => {
      report({ stage: "work", fraction: 0 });
      return send(
        await downsample(factory, compiled, bytes, dpi, (fraction) =>
          report({ stage: "work", fraction }),
        ),
      );
    }),
};

export type GhostscriptApi = typeof api;
expose(api);
