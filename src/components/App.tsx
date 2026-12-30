import { AlertCircle, Loader2, Lock, Plus, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { pdfCoreEngine } from "../engines/pdfCoreEngine.ts";
import { EngineError, type JobProgress } from "../engines/types.ts";
import { wordToPdfEngine } from "../engines/wordToPdfEngine.ts";
import { hasUnexportedChanges, useWorkspace } from "../store/workspaceStore.ts";
import type { SourceDoc } from "../types/workspace.ts";
import { detectFileKind } from "../utils/fileSignature.ts";
import { errorMessage, formatSize, isLargeJob, plural } from "../utils/format.ts";
import { AboutDialog } from "./AboutDialog.tsx";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import { PageGrid, SOURCE_COLORS } from "./PageGrid.tsx";
import { PreviewModal } from "./PreviewModal.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { UnlockPrompt, type UnlockRequest } from "./UnlockPrompt.tsx";

type Notice = { id: string; name: string; message: string };

type AskUnlock = (request: Omit<UnlockRequest, "resolve">) => Promise<Uint8Array | null>;

type ConvertWord = (
  name: string,
  bytes: Uint8Array,
  kind: "doc" | "docx",
) => Promise<Uint8Array | null>;

type Conversion = { name: string; progress: JobProgress; cancel: () => void };

/** Returns the document, an error message, or null when the user skipped it. */
async function readSource(
  file: File,
  askUnlock: AskUnlock,
  convertWord: ConvertWord,
): Promise<SourceDoc | string | null> {
  try {
    let bytes = new Uint8Array(await file.arrayBuffer());
    const kind = detectFileKind(bytes);
    if (!bytes.length) return "This file is empty.";
    if (!kind) return "This isn't a PDF or Word file.";
    if (kind === "encrypted-office") {
      return "This Office file is password protected. Remove the password in the app that created it, then try again.";
    }
    if (kind !== "pdf") {
      try {
        const converted = await convertWord(file.name, bytes, kind);
        if (!converted) return null;
        bytes = new Uint8Array(converted);
      } catch (error) {
        if (error instanceof EngineError && error.code === "corrupt") {
          return "This Word document can't be opened. It may be damaged or password protected.";
        }
        throw error;
      }
    }
    let info = await pdfCoreEngine.inspect(bytes);
    if (info.status !== "ok") {
      const unlocked = await askUnlock({ name: file.name, bytes, kind: info.status });
      if (!unlocked) return null;
      bytes = new Uint8Array(unlocked);
      info = await pdfCoreEngine.inspect(bytes);
      if (info.status !== "ok") return errorMessage(null);
    }
    return { id: crypto.randomUUID(), name: file.name, bytes, pageCount: info.pageCount };
  } catch (error) {
    return errorMessage(error);
  }
}

function useShortcuts() {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if ((e.target as Element).closest("[data-unlock]")) return;
      if ((e.target as Element).closest("input, textarea, select")) return;
      const s = useWorkspace.getState();
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      let action: (() => void) | undefined;
      if (mod && key === "z") action = e.shiftKey ? s.redo : s.undo;
      else if (mod && key === "y") action = s.redo;
      else if (mod && key === "a") action = s.selectAll;
      else if (mod && key === "d" && s.selected.size) action = s.duplicateSelected;
      else if (mod || e.altKey) return;
      else if (key === "delete" || key === "backspace") action = s.deleteSelected;
      else if (key === "r") action = () => s.rotateSelected(e.shiftKey ? -90 : 90);
      else if (key === "escape") action = s.clearSelection;
      if (action) {
        e.preventDefault();
        action();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

function useLeaveWarning() {
  const dirty = useWorkspace(hasUnexportedChanges);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // required by older browsers
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

/** Moves focus to the page grid if the focused control has disappeared. */
function restoreFocus(tries = 10) {
  requestAnimationFrame(() => {
    const el = document.activeElement;
    const lost = !el || el === document.body || (el as HTMLButtonElement).disabled;
    if (!lost || document.querySelector("dialog[open], [data-unlock]")) return;
    const next = document.querySelector<HTMLElement>('[role="option"][tabindex="0"], [data-home]');
    if (next) next.focus();
    else if (tries > 0) restoreFocus(tries - 1); // the grid renders after measuring itself
  });
}

/** Announces edits to screen readers and keeps keyboard focus from getting lost. */
function useEditFeedback() {
  const [message, setMessage] = useState("");
  useEffect(
    () =>
      useWorkspace.subscribe((s, prev) => {
        if (s.pages === prev.pages) return;
        const last = s.past.at(-1);
        const action =
          s.past.length < prev.past.length
            ? `Undone: ${prev.past.at(-1)?.label}`
            : last === prev.future[0]
              ? `Redone: ${last?.label}`
              : last?.label;
        setMessage(`${action}. ${plural(s.pages.length, "page")}.`);
        restoreFocus();
      }),
    [],
  );
  return message;
}

export function App() {
  const sources = useWorkspace((s) => s.sources);
  const hasPages = useWorkspace((s) => s.pages.length > 0);
  const canUndo = useWorkspace((s) => s.past.length > 0);
  const [loading, setLoading] = useState(0);
  const [conversion, setConversion] = useState<Conversion | null>(null);
  const [unlock, setUnlock] = useState<UnlockRequest | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const queue = useRef(Promise.resolve());
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [about, setAbout] = useState(false);
  const acceptedLarge = useRef(false);
  useShortcuts();
  useLeaveWarning();
  const feedback = useEditFeedback();

  const colors = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(sources).map((id, i) => [id, SOURCE_COLORS[i % SOURCE_COLORS.length]]),
      ),
    [sources],
  );

  function addFiles(files: File[], index?: number) {
    if (!files.length) return;
    setLoading((n) => n + files.length);
    // Batches run one after another so files keep the order they were added in.
    queue.current = queue.current.then(async () => {
      let added: SourceDoc[] = [];
      let at = index;
      const flush = () => {
        useWorkspace.getState().addSources(added, at);
        if (at !== undefined) at += added.reduce((n, d) => n + d.pageCount, 0);
        added = [];
      };
      const askUnlock: AskUnlock = (request) => {
        flush(); // show the files that are ready while this one waits
        return new Promise((resolve) =>
          setUnlock({
            ...request,
            resolve: (bytes) => {
              setUnlock(null);
              resolve(bytes);
            },
          }),
        );
      };
      let cancelled = false;
      let converted = false;
      const convertWord: ConvertWord = async (name, bytes, kind) => {
        if (cancelled) return null;
        flush();
        const controller = new AbortController();
        const cancel = () => {
          cancelled = true; // also skips the other Word files added with this one
          controller.abort();
        };
        const onProgress = (progress: JobProgress) => setConversion({ name, progress, cancel });
        onProgress({ stage: "work" });
        try {
          converted = true;
          return await wordToPdfEngine.convert(bytes, kind, {
            signal: controller.signal,
            onProgress,
          });
        } catch (error) {
          if (controller.signal.aborted) return null;
          throw error;
        } finally {
          setConversion(null);
        }
      };
      // Asks once per session before the workspace grows past the limits.
      const allow = async (bytes: number, count: number) => {
        const { sources: open, pages } = useWorkspace.getState();
        const used = new Set(pages.map((p) => p.sourceId));
        const total =
          bytes +
          [...[...used].map((id) => open[id]), ...added].reduce((n, d) => n + d.bytes.length, 0);
        const all = count + pages.length + added.reduce((n, d) => n + d.pageCount, 0);
        if (acceptedLarge.current || !isLargeJob(total, all)) return true;
        flush();
        const message =
          all > 1000
            ? `You're about to work with ${plural(all, "page")}.`
            : `You're about to work with ${formatSize(total)} of files.`;
        acceptedLarge.current = await new Promise<boolean>((resolve) =>
          setConfirm({
            message,
            resolve: (ok) => {
              setConfirm(null);
              resolve(ok);
            },
          }),
        );
        return acceptedLarge.current;
      };
      if (
        !(await allow(
          files.reduce((n, file) => n + file.size, 0),
          0,
        ))
      ) {
        setLoading((n) => n - files.length);
        return;
      }
      for (const file of files) {
        converted = false;
        const result = await readSource(file, askUnlock, convertWord);
        if (typeof result === "string") {
          setNotices((list) => [
            ...list,
            { id: crypto.randomUUID(), name: file.name, message: result },
          ]);
        } else if (result && (await allow(0, result.pageCount))) {
          added.push(result);
          if (converted) flush(); // show converted pages right away
        }
        setLoading((n) => n - 1);
      }
      flush();
    });
  }

  const browse = () => picker.current?.click();
  const percent =
    conversion?.progress.fraction === undefined
      ? undefined
      : Math.round(conversion.progress.fraction * 100);

  return (
    <div
      className="flex h-dvh flex-col"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        if (!document.querySelector("dialog[open]")) addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <input
        ref={picker}
        type="file"
        accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 border-b border-line bg-white px-3 sm:flex-nowrap sm:px-5">
        <div className="flex h-12 shrink-0 items-center gap-2 text-xl font-bold tracking-tight">
          <img src="/favicon.svg" alt="" className="size-7" />
          <span>
            My<span className="text-brand">PDF</span>
          </span>
        </div>
        {hasPages && <Toolbar onPreview={setPreview} />}
        <p className="ml-auto hidden shrink-0 items-center gap-1.5 text-sm text-muted lg:flex">
          <Lock size={14} /> Your files never leave this device
        </p>
      </header>

      <p id="grid-help" className="sr-only">
        Use the arrow keys to move between pages, Space to select, Alt and the arrow keys to
        reorder, R to rotate, Delete to remove, and Enter to preview.
      </p>

      <p aria-live="polite" className="sr-only">
        {feedback}
      </p>

      {unlock && (
        <div data-unlock className="contents">
          <UnlockPrompt request={unlock} />
        </div>
      )}

      {conversion && (
        <section
          aria-label="Converting Word document"
          className="flex shrink-0 justify-center border-b border-line bg-white px-4 py-3"
        >
          <div className="flex w-full max-w-2xl items-center gap-4">
            <div className="min-w-0 flex-1 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <p className="truncate font-medium">Converting {conversion.name}</p>
                {percent !== undefined && <span className="text-muted">{percent}%</span>}
              </div>
              <div
                role="progressbar"
                aria-label={`Converting ${conversion.name}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="h-2 overflow-hidden rounded-full bg-canvas"
              >
                <div
                  className={`h-full rounded-full bg-brand ${percent === undefined ? "w-full animate-pulse opacity-60" : "transition-[width]"}`}
                  style={percent === undefined ? undefined : { width: `${Math.max(percent, 3)}%` }}
                />
              </div>
              <p role="status" className="text-muted">
                {conversion.progress.stage === "download"
                  ? "Getting the converter ready. This only happens the first time."
                  : "Turning your Word document into pages…"}
              </p>
            </div>
            <button
              type="button"
              className="btn-tool border border-line px-4"
              onClick={conversion.cancel}
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <main className="relative min-h-0 min-w-0 flex-1">
          {hasPages ? (
            <>
              <div className="h-full sm:pr-16">
                <PageGrid
                  colors={colors}
                  onPreview={setPreview}
                  onDropFiles={(files, index) => {
                    setDropping(false);
                    addFiles(files, index);
                  }}
                />
              </div>
              <button
                type="button"
                onClick={browse}
                aria-label="Add more files"
                title="Add more files"
                className="absolute right-4 bottom-4 flex size-12 items-center justify-center rounded-full bg-brand text-white shadow-lg hover:bg-brand-dark sm:top-6 sm:bottom-auto"
              >
                <Plus size={26} />
              </button>
            </>
          ) : (
            <div
              className={`m-4 flex h-[calc(100%-2rem)] flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center ${
                dropping ? "border-brand bg-brand/5" : "border-transparent"
              }`}
            >
              <h1 className="max-w-2xl text-3xl font-bold sm:text-5xl">
                Everything you need to edit PDFs in one place
              </h1>
              <p className="mt-4 max-w-xl text-base text-muted sm:text-lg">
                Merge PDF and Word files, reorder, rotate and remove pages, then download the result
                as a PDF or Word document. Your files stay private on your device.
              </p>
              <button
                type="button"
                onClick={browse}
                data-home
                className="btn-primary mt-10 px-12 py-5 text-xl sm:px-16 sm:text-2xl"
              >
                Select files
              </button>
              <p className="mt-3 text-muted">or drop PDF and Word files here</p>
              {canUndo && (
                <button
                  type="button"
                  className="btn-tool mt-8"
                  onClick={() => useWorkspace.getState().undo()}
                >
                  <Undo2 size={16} /> Undo last change
                </button>
              )}
              <button
                type="button"
                className="absolute bottom-6 text-sm text-muted underline hover:text-ink"
                onClick={() => setAbout(true)}
              >
                License and source code
              </button>
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 mx-auto flex w-[min(28rem,calc(100%-2rem))] flex-col gap-2">
            <div role="status" className="flex justify-center">
              {loading > 0 && !unlock && !conversion && !confirm && (
                <span className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm text-white shadow-lg">
                  <Loader2 size={16} className="animate-spin" /> Opening your files…
                </span>
              )}
            </div>
            {notices.length > 0 && (
              <ul role="alert" className="pointer-events-auto max-h-60 space-y-2 overflow-y-auto">
                {notices.map((n) => (
                  <li
                    key={n.id}
                    className="flex items-start gap-3 rounded-lg border border-red-200 bg-white p-3 text-sm shadow-lg"
                  >
                    <AlertCircle size={18} className="mt-0.5 shrink-0 text-brand" />
                    <p className="min-w-0 flex-1">
                      <strong className="block truncate">{n.name}</strong>
                      {n.message}
                    </p>
                    <button
                      type="button"
                      aria-label="Dismiss"
                      className="text-muted hover:text-ink"
                      onClick={() => setNotices((list) => list.filter((x) => x.id !== n.id))}
                    >
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </main>
        {hasPages && (
          <Sidebar
            colors={colors}
            onExport={() => setExporting(true)}
            onAbout={() => setAbout(true)}
          />
        )}
      </div>

      {preview && <PreviewModal id={preview} onClose={() => setPreview(null)} />}
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      {about && <AboutDialog onClose={() => setAbout(false)} />}
      {confirm && <ConfirmDialog request={confirm} />}
    </div>
  );
}
