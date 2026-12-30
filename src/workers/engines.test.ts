/// <reference types="node" />
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { downsample, type GhostscriptFactory } from "./ghostscript.ts";
import { assemble, inspect, loadQpdf, unlock } from "./qpdf.ts";

const fixture = (name: string) => new Uint8Array(readFileSync(`e2e/fixtures/${name}`));

describe("unlocking", () => {
  it("opens a password-protected PDF only with the right password", async () => {
    const pdf = await loadQpdf();
    const locked = await pdf.lock(fixture("appendix.pdf"), { userPassword: "open sesame" });
    expect(await inspect(pdf, locked)).toEqual({ status: "password" });
    expect(await unlock(pdf, locked, "wrong")).toBeNull();
    const open = await unlock(pdf, locked, "open sesame");
    expect(await inspect(pdf, open!)).toEqual({ status: "ok", pageCount: 3 });
    expect(await pdf.isEncrypted(open!)).toBe(false);
  });

  it("detects and removes owner restrictions", async () => {
    const pdf = await loadQpdf();
    const restricted = await pdf.lock(fixture("appendix.pdf"), {
      userPassword: "",
      ownerPassword: "owner",
      permissions: { modify: "none", extract: false },
    });
    expect(await inspect(pdf, restricted)).toEqual({ status: "restricted", pageCount: 3 });
    const open = await unlock(pdf, restricted, "");
    expect(await inspect(pdf, open!)).toEqual({ status: "ok", pageCount: 3 });
  });
});

describe("compression", () => {
  it("shrinks losslessly with qpdf", async () => {
    const pdf = await loadQpdf();
    const input = await assemble(
      pdf,
      [fixture("appendix.pdf")],
      Array.from({ length: 30 }, (_, i) => ({ source: 0, pageIndex: i % 3, rotation: 0 })),
    );
    const output = await pdf.compress(input);
    expect(output.length).toBeLessThan(input.length);
    expect(await pdf.pageCount(output)).toBe(30);
  });

  it("downsamples images with Ghostscript and keeps rotation", async () => {
    const dir = "node_modules/@bentopdf/gs-wasm/assets/";
    const { default: factory } = (await import(
      /* @vite-ignore */ pathToFileURL(`${dir}gs.js`).href
    )) as {
      default: GhostscriptFactory;
    };
    const compiled = await WebAssembly.compile(readFileSync(`${dir}gs.wasm`));
    const pdf = await loadQpdf();
    const input = await pdf.rotate(fixture("report.pdf"), { angle: 90, pages: 2 });

    const progress: number[] = [];
    const balanced = await downsample(factory, compiled, input, 150, (f) => progress.push(f));
    const strong = await downsample(factory, compiled, input, 96, () => {});
    expect(balanced.length).toBeLessThan(input.length);
    expect(strong.length).toBeLessThan(balanced.length);
    expect(progress).toEqual([0, 0.5, 1]);

    const plain = await pdf.raw([strong], ["--qdf", "--object-streams=disable", "$in0", "$out"]);
    // Ghostscript bakes the rotation into the page, so it becomes landscape.
    expect(new TextDecoder("latin1").decode(plain)).toMatch(
      /\/MediaBox \[\s*0\s+0\s+792\s+612\s*\]/,
    );
    await expect(downsample(factory, compiled, new Uint8Array(10), 96, () => {})).rejects.toThrow();
  });
});
