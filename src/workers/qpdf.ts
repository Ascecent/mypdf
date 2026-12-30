import { createPdfToolkit, PdfPasswordError, type PdfToolkit } from "pdfstudio";
import type { PdfFeatures, PdfInspection } from "../engines/types.ts";

export type AssemblePage = { source: number; pageIndex: number; rotation: number };

let toolkit: Promise<PdfToolkit> | undefined;

export function loadQpdf() {
  toolkit ??= createPdfToolkit().catch((error: unknown) => {
    toolkit = undefined;
    throw error;
  });
  return toolkit;
}

export async function inspect(pdf: PdfToolkit, bytes: Uint8Array): Promise<PdfInspection> {
  try {
    const info = await pdf.getInfo(bytes);
    if (info.pageCount === 0) throw new Error("empty");
    const restricted =
      info.encryption && Object.values(info.encryption.permissions).includes(false);
    return { status: restricted ? "restricted" : "ok", pageCount: info.pageCount };
  } catch (error) {
    if (error instanceof PdfPasswordError) return { status: "password" };
    throw error;
  }
}

export async function unlock(pdf: PdfToolkit, bytes: Uint8Array, password: string) {
  try {
    return await pdf.unlock(bytes, { password });
  } catch (error) {
    if (error instanceof PdfPasswordError) return null;
    throw error;
  }
}

export function assemble(pdf: PdfToolkit, sources: Uint8Array[], pages: AssemblePage[]) {
  // Building on a single source keeps its bookmarks and attachments.
  const args = [sources.length === 1 ? "$in0" : "--empty", "--pages"];
  for (let i = 0; i < pages.length;) {
    const source = pages[i].source;
    const run: number[] = [];
    while (i < pages.length && pages[i].source === source) run.push(pages[i++].pageIndex + 1);
    args.push(`$in${source}`, run.join(","));
  }
  args.push("--");
  for (const angle of [90, 180, 270]) {
    const targets = pages.flatMap((p, index) => (p.rotation === angle ? [index + 1] : []));
    if (targets.length) args.push(`--rotate=+${angle}:${targets.join(",")}`);
  }
  args.push("$out");
  return pdf.raw(sources, args);
}

export async function features(pdf: PdfToolkit, bytes: Uint8Array): Promise<PdfFeatures> {
  const json = await pdf.raw(
    [bytes],
    [
      "--json=2",
      "--json-key=outlines",
      "--json-key=acroform",
      "--json-key=attachments",
      "$in0",
      "$out",
    ],
  );
  const info = JSON.parse(new TextDecoder().decode(json));
  return {
    bookmarks: info.outlines.length > 0,
    attachments: Object.keys(info.attachments).length > 0,
    forms: info.acroform.fields.length > 0,
  };
}
