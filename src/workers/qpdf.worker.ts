import "./muteConsole.ts";
import { expose } from "comlink";
import { assemble, features, inspect, loadQpdf, unlock, type AssemblePage } from "./qpdf.ts";
import { attempt, send } from "./shared.ts";

const api = {
  inspect: (bytes: Uint8Array) => attempt(loadQpdf, "corrupt", (pdf) => inspect(pdf, bytes)),
  features: (bytes: Uint8Array) => attempt(loadQpdf, "corrupt", (pdf) => features(pdf, bytes)),
  unlock: (bytes: Uint8Array, password: string) =>
    attempt(loadQpdf, "corrupt", async (pdf) => send(await unlock(pdf, bytes, password))),
  assemble: (sources: Uint8Array[], pages: AssemblePage[]) =>
    attempt(loadQpdf, "failed", async (pdf) => send(await assemble(pdf, sources, pages))),
  compress: (bytes: Uint8Array) =>
    attempt(loadQpdf, "failed", async (pdf) => send(await pdf.compress(bytes))),
};

export type QpdfApi = typeof api;
expose(api);
