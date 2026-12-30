import { EngineError } from "../engines/types.ts";

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function errorMessage(error: unknown) {
  const code =
    error instanceof EngineError ? error.code : error instanceof RangeError ? "memory" : "failed";
  switch (code) {
    case "corrupt":
      return "This file is damaged and can't be opened.";
    case "memory":
      return "Your device ran out of memory. Try working with fewer or smaller files.";
    case "load":
      return "The editor couldn't finish loading. Check your connection and try again.";
    case "cancelled":
      return "Cancelled.";
    default:
      return "Something went wrong. Please try again.";
  }
}
