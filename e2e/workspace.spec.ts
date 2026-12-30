import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

const fixture = (name: string) => `e2e/fixtures/${name}`;
const cards = (page: Page) => page.getByRole("option");

async function order(page: Page) {
  return cards(page).evaluateAll((els) =>
    els.map((el) => el.getAttribute("aria-label")!.replace(/^Page \d+, /, "")).join(" | "),
  );
}

async function readPdf(path: string) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 });
  const doc = await task.promise;
  const pages: { rotate: number; text: string }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push({
      rotate: page.rotate,
      text: content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
    });
  }
  await task.destroy();
  return pages;
}

async function exportPdf(page: Page, name: string, onlySelected = false) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByLabel("File name").fill(name);
  if (onlySelected) await page.getByLabel(/Selected pages only/).check();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download \d/ }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`${name}.pdf`);
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  await page.getByRole("button", { name: "Back to editing" }).click();
  return readPdf(await download.path());
}

let problems: string[] = [];

test.beforeEach(async ({ page, context, baseURL }) => {
  problems = [];
  context.on("request", (request) => {
    const url = request.url();
    if (url.startsWith("blob:") || url.startsWith("data:")) return;
    if (new URL(url).origin !== baseURL) problems.push(`external request: ${url}`);
    if (request.method() !== "GET") problems.push(`${request.method()} ${url}`);
    const sent = `${decodeURIComponent(url)} ${request.postData() ?? ""} ${JSON.stringify(request.headers())}`;
    if (/report|appendix|sample\.doc|secret-name|hunter2|Quarterly/.test(sent)) {
      problems.push(`leak: ${url}`);
    }
  });
  page.on("console", (message) => {
    const text = message.text();
    if (
      /exception handling 'try' instruction is deprecated|microtasks on this page was reordered|downloadable font: glyf: empty gid/.test(
        text,
      )
    )
      return;
    problems.push(`console.${message.type()}: ${text.slice(0, 300)}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  await page.goto("/");
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

async function load(page: Page) {
  await page
    .getByTestId("file-input")
    .setInputFiles([fixture("report.pdf"), fixture("appendix.pdf")]);
  await expect(cards(page)).toHaveCount(5);
}

test("edit pages and export the result", async ({ page }) => {
  await load(page);
  await expect(cards(page).first().locator("canvas")).toBeVisible();

  // Drag the last page to the front.
  const from = (await cards(page).nth(4).boundingBox())!;
  const to = (await cards(page).nth(0).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 20, from.y + from.height / 2, { steps: 3 });
  await page.mouse.move(to.x + 20, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
  expect(await order(page)).toMatch(/^appendix\.pdf, page 3 \| report\.pdf, page 1/);

  await page.waitForTimeout(100); // clicks are ignored for 50 ms after a drag
  await cards(page).nth(0).click();
  await page.getByRole("button", { name: "Rotate right" }).click();
  await cards(page).nth(2).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(cards(page)).toHaveCount(4);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(cards(page)).toHaveCount(5);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(cards(page)).toHaveCount(4);

  const pages = await exportPdf(page, "secret-name");
  expect(pages.map((p) => p.rotate)).toEqual([180, 0, 0, 0]);
  expect(pages[0].text).toContain("Appendix page 3");
  expect(pages[1].text).toContain("Quarterly Operations Report");
  expect(pages[2].text).toContain("Appendix page 1");

  await cards(page).nth(2).click();
  await cards(page)
    .nth(3)
    .click({ modifiers: ["Shift"] });
  await expect(page.getByText("2 selected")).toBeVisible();
  expect(await exportPdf(page, "subset", true)).toHaveLength(2);

  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookie: document.cookie,
    dbs: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
  }));
  expect(stored).toEqual({ local: 0, session: 0, cookie: "", dbs: 0, caches: 0 });
});

test("keyboard editing, preview and removing a file", async ({ page }) => {
  await load(page);
  await cards(page).first().focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Alt+ArrowRight");
  expect(await order(page)).toMatch(/^report\.pdf, page 2 \| report\.pdf, page 1/);
  await expect(cards(page).nth(1)).toBeFocused();
  await page.keyboard.press("r");
  await expect(cards(page).nth(1)).toHaveAttribute("aria-label", /rotated 90/);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cards(page).nth(1)).not.toHaveAttribute("aria-label", /rotated/);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(cards(page).nth(1)).toHaveAttribute("aria-label", /rotated 90/);

  await page.keyboard.press("Enter");
  const preview = page.getByRole("dialog", { name: "Page preview" });
  await expect(preview.locator("canvas")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(preview).toContainText("3 / 5");
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();

  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(cards(page)).toHaveCount(6);
  await page.getByRole("button", { name: "Remove appendix.pdf" }).click();
  await expect(cards(page)).toHaveCount(3);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(page.getByRole("button", { name: "Select files" })).toBeVisible();
  await page.getByRole("button", { name: "Undo last change" }).click();
  await expect(cards(page)).toHaveCount(3);
});

test("drops files at a position and rejects invalid ones", async ({ page, browserName }) => {
  await load(page);
  await page.getByTestId("file-input").setInputFiles([
    { name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") },
    { name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\ngarbage") },
  ]);
  await expect(page.getByText("This isn't a PDF or Word file.")).toBeVisible();
  await expect(page.getByText("This file is damaged")).toBeVisible();

  if (browserName !== "chromium") return; // synthetic file drops are only reliable in Chromium
  const data = readFileSync(fixture("appendix.pdf")).toString("base64");
  const transfer = await page.evaluateHandle((b64) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "dropped.pdf"));
    return dt;
  }, data);
  const box = (await cards(page).nth(1).boundingBox())!;
  const at = { dataTransfer: transfer, clientX: box.x + 10, clientY: box.y + 50 };
  await cards(page).nth(1).dispatchEvent("dragover", at);
  await cards(page).nth(1).dispatchEvent("drop", at);
  await expect(cards(page)).toHaveCount(8);
  await expect(cards(page).nth(1)).toHaveAttribute("aria-label", /dropped\.pdf, page 1/);
});

test("buttons on a page act on that page only", async ({ page }) => {
  await load(page);
  const onCard = (i: number, label: string) =>
    cards(page).nth(i).getByTitle(`${label} (this page)`);
  await cards(page).nth(0).click();

  await onCard(2, "Rotate right").dblclick();
  await expect(cards(page).nth(2)).toHaveAttribute("aria-label", /rotated 180/);
  await onCard(2, "Rotate left").click();
  await expect(cards(page).nth(2)).toHaveAttribute("aria-label", /rotated 90/);
  await expect(cards(page).nth(0)).not.toHaveAttribute("aria-label", /rotated/);

  await onCard(3, "Duplicate").click();
  await expect(cards(page)).toHaveCount(6);
  await onCard(1, "Delete").click();
  await expect(cards(page)).toHaveCount(5);
  expect(await order(page)).toMatch(/^report\.pdf, page 1 \| appendix\.pdf, page 1/);
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+d");
  await expect(cards(page)).toHaveCount(6);
});

async function lockedFile(name: string, userPassword: string) {
  const { createPdfToolkit } = await import("pdfstudio");
  const pdf = await createPdfToolkit();
  const bytes = await pdf.lock(new Uint8Array(readFileSync(fixture("appendix.pdf"))), {
    userPassword,
    ownerPassword: "owner-secret",
    permissions: { modify: "none" },
  });
  return { name, mimeType: "application/pdf", buffer: Buffer.from(bytes) };
}

test("unlocks protected PDFs", async ({ page }) => {
  const input = page.getByTestId("file-input");
  await input.setInputFiles([
    { name: "plain.pdf", mimeType: "application/pdf", buffer: readFileSync(fixture("report.pdf")) },
    await lockedFile("locked.pdf", "hunter2-secret"),
    await lockedFile("skipped.pdf", "other"),
    await lockedFile("restricted.pdf", ""),
  ]);

  await expect(page.getByText("locked.pdf is password protected")).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toBeFocused();
  await password.fill("nope");
  await password.press("Enter");
  await expect(page.getByText("That password isn't right")).toBeVisible();
  await password.fill("hunter2-secret");
  await page.getByRole("button", { name: "Unlock" }).click();

  await expect(page.getByText("skipped.pdf is password protected")).toBeVisible();
  await expect(password).toHaveValue("");
  await page.getByRole("button", { name: "Skip this file" }).click();

  await expect(page.getByText("restricted.pdf has restrictions")).toBeVisible();
  const remove = page.getByRole("button", { name: "Remove restrictions" });
  await expect(remove).toBeDisabled();
  await page.getByLabel(/authorized to remove/).check();
  await remove.click();
  await expect(cards(page)).toHaveCount(8);
  expect(await exportPdf(page, "unlocked")).toHaveLength(8);
});

test("compresses on export and can be cancelled", async ({ page, browserName }) => {
  await page.getByTestId("file-input").setInputFiles(fixture("report.pdf"));
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByLabel(/Balanced/).check();

  // Intercepting worker requests breaks cross-origin isolation in other engines.
  if (browserName === "chromium") {
    // Hold the download open so there is time to cancel.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/gs.wasm", async (route) => {
      await held;
      await route.abort().catch(() => {});
    });
    await page.getByRole("button", { name: /^Download \d/ }).click();
    await expect(page.getByText(/Getting the compressor ready/)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    release();
    await page.unroute("**/gs.wasm");
  }
  await expect(page.getByLabel(/Balanced/)).toBeChecked();

  for (const level of ["Lossless", "Balanced", "Strong"]) {
    await page.getByLabel(new RegExp(level)).check();
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: /^Download \d/ }).click();
    const path = await (await downloading).path();
    if (level !== "Lossless") {
      await expect(page.getByText(/% smaller/)).toBeVisible();
      expect(readFileSync(path).length).toBeLessThan(500_000);
    }
    expect(await readPdf(path)).toHaveLength(2);
    await page.getByRole("button", { name: "Change settings" }).click();
  }
  await page.getByRole("button", { name: "Close" }).click();
  await expect(cards(page)).toHaveCount(2);
});

function readDocx(path: string) {
  const zip = readFileSync(path);
  let at = zip.readUInt32LE(zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])) + 16);
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    if (name === "word/document.xml") {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      const xml = (zip.readUInt16LE(at + 10) ? inflateRawSync(data) : data).toString();
      return [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(" ");
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error("not a Word document");
}

/** Holds a download open until the returned function is called. */
async function hold(page: Page, pattern: string) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(pattern, async (route) => {
    await held;
    await route.abort().catch(() => {});
  });
  return async () => {
    release();
    await page.unroute(pattern);
  };
}

test("converts Word documents on import and exports to Word", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const slow = { timeout: 60_000 };
  const input = page.getByTestId("file-input");
  const canHold = browserName === "chromium";

  if (canHold) {
    const release = await hold(page, "**/soffice.wasm");
    await input.setInputFiles([fixture("sample.docx"), fixture("sample.doc")]);
    await expect(page.getByText("Converting sample.docx")).toBeVisible();
    await expect(page.getByText(/Getting the converter ready/)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await release();
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  }

  await input.setInputFiles([
    fixture("sample.docx"),
    fixture("appendix.pdf"),
    fixture("sample.doc"),
  ]);
  await expect(cards(page)).toHaveCount(7, slow);
  expect(await order(page)).toMatch(
    /^sample\.docx, page 1 .* appendix\.pdf, page 1 .* sample\.doc, page 2$/,
  );

  if (canHold) {
    const transfer = await page.evaluateHandle(
      (b64) => {
        const dt = new DataTransfer();
        dt.items.add(
          new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "dropped.docx"),
        );
        return dt;
      },
      readFileSync(fixture("sample.docx")).toString("base64"),
    );
    const box = (await cards(page).nth(1).boundingBox())!;
    const at = { dataTransfer: transfer, clientX: box.x + 10, clientY: box.y + 50 };
    await cards(page).nth(1).dispatchEvent("dragover", at);
    await cards(page).nth(1).dispatchEvent("drop", at);
    await expect(cards(page)).toHaveCount(9, slow);
    await expect(cards(page).nth(1)).toHaveAttribute("aria-label", /dropped\.docx, page 1/);
    await page.getByRole("button", { name: "Remove dropped.docx" }).click();
  }

  // Keep one converted page and one PDF page, in reverse order.
  await page.getByRole("button", { name: "Remove sample.doc", exact: true }).click();
  await cards(page).nth(2).click();
  await page.keyboard.press("Alt+ArrowLeft");
  await page.keyboard.press("Alt+ArrowLeft");
  await cards(page)
    .nth(1)
    .click({ modifiers: ["ControlOrMeta"] });

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByLabel("File name")).toHaveValue("appendix");
  await page.getByLabel(/Selected pages only/).check();
  await page.getByLabel(/Balanced/).check();
  await page.getByLabel("Word (.docx)").check();
  await expect(page.getByLabel(/Balanced/)).toHaveCount(0);
  await expect(page.getByText(/scanned pages/)).toBeVisible();

  // Playwright can't intercept requests while the LibreOffice worker is alive,
  // so cancel as soon as the converter starts loading.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[role="progressbar"][aria-label*="converter"]')) return;
      const cancel = [...document.querySelectorAll("dialog button")].find(
        (el) => el.textContent === "Cancel",
      ) as HTMLButtonElement | undefined;
      if (!cancel) return;
      observer.disconnect();
      cancel.click();
    });
    observer.observe(document.body, { subtree: true, childList: true });
  });
  await page.getByRole("button", { name: /^Download \d/ }).click();
  await expect(page.getByLabel("Word (.docx)")).toBeChecked();
  await expect(page.getByRole("alert")).toHaveCount(0);

  const downloading = page.waitForEvent("download", slow);
  await page.getByRole("button", { name: /^Download \d/ }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("appendix.docx");
  await expect(page.getByText("Your Word document is ready")).toBeVisible();
  const text = readDocx(await download.path());
  expect(text).toMatch(/Appendix page 1[\s\S]*Quarterly Operations Report/);
  expect(text).not.toContain("Appendix page 2");

  await page.getByRole("button", { name: "Change settings" }).click();
  await page.getByLabel("PDF", { exact: true }).check();
  await expect(page.getByLabel(/Balanced/)).toBeChecked();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(cards(page)).toHaveCount(5);

  const stored = await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    (await indexedDB.databases()).length,
    (await caches.keys()).length,
  ]);
  expect(stored).toEqual([0, 0, 0, 0]);
});

async function storedData(page: Page) {
  return page.evaluate(async () => {
    let files = 0;
    try {
      const root = await navigator.storage.getDirectory();
      for await (const _ of (root as unknown as { keys(): AsyncIterable<string> }).keys()) files++;
    } catch {
      // Private file storage isn't available here.
    }
    return {
      local: localStorage.length,
      session: sessionStorage.length,
      cookie: document.cookie,
      dbs: (await indexedDB.databases()).length,
      caches: (await caches.keys()).length,
      workers: (await navigator.serviceWorker.getRegistrations()).length,
      files,
    };
  });
}

async function exportWith(page: Page, option: RegExp | string) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByLabel(option).check();
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("button", { name: /^Download \d/ }).click();
  const path = await (await downloading).path();
  await page.getByRole("button", { name: "Back to editing" }).click();
  return path;
}

test("full workflow stays private and keeps working offline", async ({ page, context }) => {
  test.setTimeout(150_000);
  const slow = { timeout: 60_000 };
  await page
    .getByTestId("file-input")
    .setInputFiles([fixture("report.pdf"), fixture("appendix.pdf"), fixture("sample.docx")]);
  await expect(cards(page)).toHaveCount(7, slow);

  // Move the first Word page to the front, rotate it, and drop two PDF pages.
  await cards(page).nth(5).click();
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Move earlier" }).click();
  await page.getByRole("button", { name: "Rotate right" }).click();
  await cards(page).nth(3).click();
  await cards(page)
    .nth(6)
    .click({ modifiers: ["ControlOrMeta"] });
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(cards(page)).toHaveCount(5);

  const path = await exportWith(page, /Strong/);
  expect(readFileSync(path).length).toBeLessThan(readFileSync(fixture("report.pdf")).length);
  const pages = await readPdf(path);
  expect(pages).toHaveLength(5);
  expect(pages[0].text).toContain("The quarterly report covers revenue");
  expect(pages[1].text).toContain("Quarterly Operations Report");
  expect(pages[3].text).toContain("Appendix page 2");
  expect(pages[4].text).toContain("Appendix page 3");

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 });
  const doc = await task.promise;
  const sizes = [];
  for (let i = 1; i <= 2; i++) {
    const { width, height } = (await doc.getPage(i)).getViewport({ scale: 1 });
    sizes.push(width > height ? "landscape" : "portrait");
  }
  await task.destroy();
  expect(sizes).toEqual(["landscape", "portrait"]);

  await cards(page).nth(3).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByLabel(/Selected pages only/).check();
  await page.getByLabel("Word (.docx)").check();
  const downloading = page.waitForEvent("download", slow);
  await page.getByRole("button", { name: /^Download \d/ }).click();
  await downloading;
  await page.getByRole("button", { name: "Back to editing" }).click();

  await context.setOffline(true);
  await page.getByTestId("file-input").setInputFiles(fixture("sample.doc"));
  await expect(cards(page)).toHaveCount(7, slow);
  await cards(page).nth(1).click();
  await page.getByRole("button", { name: "Duplicate" }).click();
  expect(await readPdf(await exportWith(page, /Lossless/))).toHaveLength(8);
  expect(await readPdf(await exportWith(page, /Balanced/))).toHaveLength(8);

  await cards(page).nth(4).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByLabel(/Selected pages only/).check();
  await page.getByLabel("Word (.docx)").check();
  const offline = page.waitForEvent("download", slow);
  await page.getByRole("button", { name: /^Download \d/ }).click();
  expect(readDocx(await (await offline).path())).toContain("Appendix page 2");
  await context.setOffline(false);

  expect(await storedData(page)).toEqual({
    local: 0,
    session: 0,
    cookie: "",
    dbs: 0,
    caches: 0,
    workers: 0,
    files: 0,
  });
  expect(await context.cookies()).toEqual([]);
});

test("warns before leaving with unexported changes", async ({ page }) => {
  const warns = () =>
    page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
  expect(await warns()).toBe(false);
  await load(page);
  await expect.poll(warns).toBe(true);
  await exportPdf(page, "saved");
  await expect.poll(warns).toBe(false);
  await cards(page).first().focus();
  await page.keyboard.press("r");
  await expect.poll(warns).toBe(true);
});

test("asks before large jobs", async ({ page }) => {
  const { createPdfToolkit } = await import("pdfstudio");
  const pdf = await createPdfToolkit();
  const source = new Uint8Array(readFileSync(fixture("appendix.pdf")));
  const many = async (count: number) => ({
    name: "many.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(
      await pdf.raw(
        [source],
        ["--empty", "--pages", "$in0", Array(count).fill(1).join(","), "--", "$out"],
      ),
    ),
  });
  const input = page.getByTestId("file-input");
  const confirm = page.getByRole("dialog", { name: "Large job" });

  await input.setInputFiles(await many(1001));
  await expect(confirm).toContainText("1001 pages");
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(cards(page)).toHaveCount(0);

  await input.setInputFiles(await many(1001));
  await confirm.getByRole("button", { name: "Continue anyway" }).click();
  await expect(page.getByText("1001 pages", { exact: true })).toBeVisible();
  expect(await cards(page).count()).toBeLessThan(100); // only visible pages are rendered

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("button", { name: /^Download \d/ }).click();
  await expect(page.getByRole("button", { name: "Go back" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /^Download \d/ })).toBeFocused();
  await page.keyboard.press("Enter");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Continue anyway" }).click();
  const output = new Uint8Array(readFileSync(await (await downloading).path()));
  expect(await pdf.pageCount(output)).toBe(1001);
});

test("discloses what an export can't keep", async ({ page }) => {
  await page
    .getByTestId("file-input")
    .setInputFiles([fixture("form.pdf"), fixture("appendix.pdf")]);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByText("Bookmarks won't be kept")).toBeVisible();
  await expect(page.getByText(/Form fields/)).toHaveCount(0);
  await page.getByLabel(/Strong/).check();
  await expect(page.getByText(/Form fields/)).toBeVisible();
});

test("works with the keyboard alone and manages focus", async ({ page }) => {
  await load(page);
  await expect(cards(page).first()).toBeFocused();
  await page.keyboard.press("r");
  await expect(cards(page).first()).toHaveAttribute("aria-label", /rotated 90/);
  await expect(page.getByText("Rotate pages. 5 pages.")).toBeAttached();
  await page.keyboard.press("Delete");
  await expect(cards(page)).toHaveCount(4);
  await expect(cards(page).first()).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Close preview" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(cards(page).first()).toBeFocused();

  const open = page.getByRole("button", { name: "Export", exact: true });
  await open.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /^Download \d/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Download again" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();

  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(page.getByRole("button", { name: "Select files" })).toBeFocused();
});

test("offers the license and source code", async ({ page, request }) => {
  await page.getByRole("button", { name: "License and source code" }).click();
  const dialog = page.getByRole("dialog", { name: "License and source code" });
  const href = (name: string) => dialog.getByRole("link", { name }).getAttribute("href");
  expect(await (await request.get((await href("Read the license"))!)).text()).toContain(
    "GNU AFFERO GENERAL PUBLIC LICENSE",
  );
  expect(await (await request.get((await href("Third-party notices"))!)).text()).toContain(
    "Ghostscript",
  );
  const downloading = page.waitForEvent("download");
  await dialog.getByRole("link", { name: "Download the source code" }).click();
  const archive = await downloading;
  expect(archive.suggestedFilename()).toBe("mypdf-source.tar.gz");
  expect(readFileSync(await archive.path()).length).toBeGreaterThan(100_000);
});
