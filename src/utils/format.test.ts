import { describe, expect, it } from "vite-plus/test";
import { EngineError } from "../engines/types.ts";
import { errorMessage, isLargeJob } from "./format.ts";

describe("isLargeJob", () => {
  it("flags jobs above the size or page limits", () => {
    const mb = 1024 * 1024;
    expect(isLargeJob(200 * mb, 1000)).toBe(false);
    expect(isLargeJob(201 * mb, 1)).toBe(true);
    expect(isLargeJob(1, 1001)).toBe(true);
    expect(isLargeJob(1, 201, true)).toBe(true);
  });
});

describe("errorMessage", () => {
  it("never exposes internal error text", () => {
    expect(errorMessage(new Error("secret.pdf"))).toBe("Something went wrong. Please try again.");
    expect(errorMessage(new RangeError("x"))).toMatch(/out of memory/);
    expect(errorMessage(new EngineError("corrupt"))).toMatch(/damaged/);
    expect(errorMessage(new DOMException("x", "NotReadableError"))).toMatch(/couldn't be read/);
  });
});
