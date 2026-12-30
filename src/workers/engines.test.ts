/// <reference types="node" />
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { downsample, type GhostscriptFactory } from "./ghostscript.ts";
import { assemble, features, inspect, loadQpdf, unlock } from "./qpdf.ts";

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

describe("what an export keeps", () => {
  const both = (source: number) =>
    [0, 1].map((pageIndex) => ({ source, pageIndex, rotation: 0 as const }));

  async function read(bytes: Uint8Array) {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
    const doc = await task.promise;
    const outline = (await doc.getOutline()) ?? [];
    const links: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      for (const a of await (await doc.getPage(i)).getAnnotations()) {
        if (a.subtype !== "Link") continue;
        links.push(a.url ?? `page ${(await doc.getPageIndex(a.dest[0])) + 1}`);
      }
    }
    await task.destroy();
    const pdf = await loadQpdf();
    return {
      outline: outline.map((o) => o.title),
      links,
      forms: (await features(pdf, bytes)).forms,
    };
  }

  it("detects bookmarks and form fields", async () => {
    const pdf = await loadQpdf();
    expect(await features(pdf, fixture("form.pdf"))).toEqual({
      bookmarks: true,
      attachments: false,
      forms: true,
    });
    expect(await features(pdf, fixture("appendix.pdf"))).toEqual({
      bookmarks: false,
      attachments: false,
      forms: false,
    });
  });

  it("keeps bookmarks, links and forms from a single file", async () => {
    const pdf = await loadQpdf();
    const output = await assemble(pdf, [fixture("form.pdf")], both(0).reverse());
    const expected = {
      outline: ["Chapter two"],
      links: ["https://example.com/", "page 1"],
      forms: true,
    };
    expect(await read(output)).toEqual(expected);
    expect(await read(await pdf.compress(output))).toEqual(expected);
  });

  it("keeps links and forms but drops bookmarks when merging", async () => {
    const pdf = await loadQpdf();
    const output = await assemble(
      pdf,
      [fixture("appendix.pdf"), fixture("form.pdf")],
      [...both(0), ...both(1)],
    );
    expect(await read(output)).toEqual({
      outline: [],
      links: ["https://example.com/", "page 4"],
      forms: true,
    });
  });

  it("flattens forms under lossy compression", async () => {
    const dir = "node_modules/@bentopdf/gs-wasm/assets/";
    const { default: factory } = (await import(
      /* @vite-ignore */ pathToFileURL(`${dir}gs.js`).href
    )) as { default: GhostscriptFactory };
    const compiled = await WebAssembly.compile(readFileSync(`${dir}gs.wasm`));
    const output = await downsample(factory, compiled, fixture("form.pdf"), 150, () => {});
    expect(await read(output)).toEqual({
      outline: ["Chapter two"],
      links: ["https://example.com/", "page 2"],
      forms: false,
    });
  });
});
