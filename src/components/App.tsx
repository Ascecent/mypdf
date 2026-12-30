import { AlertCircle, Loader2, Lock, Plus, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { pdfCoreEngine } from "../engines/pdfCoreEngine.ts";
import { useWorkspace } from "../store/workspaceStore.ts";
import type { SourceDoc } from "../types/workspace.ts";
import { detectFileKind } from "../utils/fileSignature.ts";
import { errorMessage } from "../utils/format.ts";
import { ExportDialog } from "./ExportDialog.tsx";
import { PageGrid, SOURCE_COLORS } from "./PageGrid.tsx";
import { PreviewModal } from "./PreviewModal.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { UnlockPrompt, type UnlockRequest } from "./UnlockPrompt.tsx";

type Notice = { id: string; name: string; message: string };

type AskUnlock = (request: Omit<UnlockRequest, "resolve">) => Promise<Uint8Array | null>;

/** Returns the document, an error message, or null when the user skipped it. */
async function readSource(file: File, askUnlock: AskUnlock): Promise<SourceDoc | string | null> {
  try {
    let bytes = new Uint8Array(await file.arrayBuffer());
    const kind = detectFileKind(bytes);
    if (kind === "doc" || kind === "docx")
      return "Word documents can't be added yet. Please use a PDF.";
    if (kind !== "pdf") return "This isn't a PDF file.";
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

export function App() {
  const sources = useWorkspace((s) => s.sources);
  const hasPages = useWorkspace((s) => s.pages.length > 0);
  const canUndo = useWorkspace((s) => s.past.length > 0);
  const [loading, setLoading] = useState(0);
  const [unlock, setUnlock] = useState<UnlockRequest | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const queue = useRef(Promise.resolve());
  useShortcuts();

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
      for (const file of files) {
        const result = await readSource(file, askUnlock);
        if (typeof result === "string") {
          setNotices((list) => [
            ...list,
            { id: crypto.randomUUID(), name: file.name, message: result },
          ]);
        } else if (result) added.push(result);
        setLoading((n) => n - 1);
      }
      flush();
    });
  }

  const browse = () => picker.current?.click();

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
        accept=".pdf,application/pdf"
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
        reorder, and Enter to preview.
      </p>

      {unlock && (
        <div data-unlock className="contents">
          <UnlockPrompt request={unlock} />
        </div>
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
                Merge files, reorder, rotate, duplicate and remove pages, then download the result.
                Your files stay private on your device.
              </p>
              <button
                type="button"
                onClick={browse}
                className="btn-primary mt-10 px-12 py-5 text-xl sm:px-16 sm:text-2xl"
              >
                Select PDF files
              </button>
              <p className="mt-3 text-muted">or drop PDFs here</p>
              {canUndo && (
                <button
                  type="button"
                  className="btn-tool mt-8"
                  onClick={() => useWorkspace.getState().undo()}
                >
                  <Undo2 size={16} /> Undo last change
                </button>
              )}
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 mx-auto flex w-[min(28rem,calc(100%-2rem))] flex-col gap-2">
            <div role="status" className="flex justify-center">
              {loading > 0 && !unlock && (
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
        {hasPages && <Sidebar colors={colors} onExport={() => setExporting(true)} />}
      </div>

      {preview && <PreviewModal id={preview} onClose={() => setPreview(null)} />}
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </div>
  );
}
