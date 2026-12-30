import { readFileSync } from "node:fs";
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
  await page.getByRole("button", { name: "Export PDF" }).click();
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
    if (/report|appendix|secret-name|hunter2/.test(url)) problems.push(`leak: ${url}`);
  });
  page.on("console", (message) => {
    const text = message.text();
    if (
      /exception handling 'try' instruction is deprecated|microtasks on this page was reordered/.test(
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
  await expect(page.getByRole("button", { name: "Select PDF files" })).toBeVisible();
  await page.getByRole("button", { name: "Undo last change" }).click();
  await expect(cards(page)).toHaveCount(3);
});

test("drops files at a position and rejects invalid ones", async ({ page, browserName }) => {
  await load(page);
  await page.getByTestId("file-input").setInputFiles([
    { name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") },
    { name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\ngarbage") },
  ]);
  await expect(page.getByText("This isn't a PDF file.")).toBeVisible();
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
  await page.getByRole("button", { name: "Export PDF" }).click();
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
