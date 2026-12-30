import { describe, expect, it } from "vite-plus/test";
import { detectFileKind } from "./fileSignature.ts";

const text = (s: string) => new TextEncoder().encode(s);

/** A ZIP with one empty stored entry. */
function zip(name: string) {
  const entry = text(name);
  const bytes = new Uint8Array(30 + 46 + 22 + entry.length * 2);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(26, entry.length, true);
  bytes.set(entry, 30);
  const dir = 30 + entry.length;
  view.setUint32(dir, 0x02014b50, true);
  view.setUint16(dir + 28, entry.length, true);
  bytes.set(entry, dir + 46);
  const end = dir + 46 + entry.length;
  view.setUint32(end, 0x06054b50, true);
  view.setUint16(end + 10, 1, true);
  view.setUint32(end + 16, dir, true);
  return bytes;
}

function ole(stream: string) {
  const bytes = new Uint8Array(1024);
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  bytes.set(
    Array.from(stream).flatMap((c) => [c.charCodeAt(0), 0]),
    512,
  );
  return bytes;
}

describe("detectFileKind", () => {
  it("recognizes PDF, including after leading junk", () => {
    expect(detectFileKind(text("%PDF-1.7\n"))).toBe("pdf");
    expect(detectFileKind(text("junk\n%PDF-1.4"))).toBe("pdf");
  });

  it("recognizes Word documents", () => {
    expect(detectFileKind(zip("word/document.xml"))).toBe("docx");
    expect(detectFileKind(ole("WordDocument"))).toBe("doc");
    expect(detectFileKind(ole("EncryptedPackage"))).toBe("encrypted-office");
  });

  it("rejects other files", () => {
    expect(detectFileKind(new Uint8Array())).toBeNull();
    expect(detectFileKind(text("hello world"))).toBeNull();
    expect(detectFileKind(text(`${" ".repeat(2000)}%PDF-1.7`))).toBeNull();
    expect(detectFileKind(zip("xl/workbook.xml"))).toBeNull();
    expect(detectFileKind(zip("word/document.xml").slice(0, 40))).toBeNull();
    expect(detectFileKind(ole("Workbook"))).toBeNull();
  });
});
