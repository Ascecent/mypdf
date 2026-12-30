export type FileKind = "pdf" | "docx" | "doc" | "encrypted-office";

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function matches(bytes: Uint8Array, signature: number[], at = 0) {
  return at + signature.length <= bytes.length && signature.every((b, i) => bytes[at + i] === b);
}

function indexOf(bytes: Uint8Array, pattern: number[], limit = bytes.length) {
  const end = Math.min(limit, bytes.length - pattern.length);
  for (
    let i = bytes.indexOf(pattern[0]);
    i !== -1 && i <= end;
    i = bytes.indexOf(pattern[0], i + 1)
  ) {
    if (matches(bytes, pattern, i)) return i;
  }
  return -1;
}

/** Walks the ZIP central directory looking for one entry name. */
function zipHasEntry(bytes: Uint8Array, wanted: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const lowest = Math.max(0, end - 0xffff);
  while (end >= lowest && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < lowest) return false;

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return false;
    const nameLength = view.getUint16(at + 28, true);
    if (decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)) === wanted) return true;
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return false;
}

/** Identifies a file from its content. The name and MIME type are ignored. */
export function detectFileKind(bytes: Uint8Array): FileKind | null {
  if (matches(bytes, ZIP)) return zipHasEntry(bytes, "word/document.xml") ? "docx" : null;
  if (matches(bytes, OLE)) {
    // OLE containers also hold Excel and PowerPoint files; only Word has this stream.
    const has = (stream: string) =>
      indexOf(
        bytes,
        Array.from(stream).flatMap((c) => [c.charCodeAt(0), 0]),
      ) !== -1;
    if (has("WordDocument")) return "doc";
    // Office wraps password-protected .docx files in an OLE container.
    return has("EncryptedPackage") ? "encrypted-office" : null;
  }
  // The PDF header may be preceded by a little junk.
  return indexOf(bytes, PDF, 1024) === -1 ? null : "pdf";
}
