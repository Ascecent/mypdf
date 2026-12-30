import { CheckCircle2, Download, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  exportLosses,
  exportPdf,
  exportWord,
  type ExportProgress,
  type ExportResult,
} from "../engines/exportPipeline.ts";
import { pdfCompressionEngine } from "../engines/pdfCompressionEngine.ts";
import { pdfCoreEngine } from "../engines/pdfCoreEngine.ts";
import { pdfToWordEngine } from "../engines/pdfToWordEngine.ts";
import type { CompressionLevel, PdfFeatures } from "../engines/types.ts";
import { useWorkspace } from "../store/workspaceStore.ts";
import { errorMessage, formatSize, isLargeJob, plural } from "../utils/format.ts";
import { Modal } from "./Modal.tsx";

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function download(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Safari needs the URL to stay alive briefly after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const LEVELS: { value: CompressionLevel | "none"; label: string; hint: string }[] = [
  { value: "none", label: "None", hint: "Keep the file as it is" },
  { value: "lossless", label: "Lossless", hint: "Same quality, modest savings" },
  { value: "balanced", label: "Balanced", hint: "Good quality, smaller file" },
  { value: "strong", label: "Strong", hint: "Smallest file, lower image quality" },
];

const STEPS: Record<ExportProgress["step"], string> = {
  assemble: "Preparing your PDF…",
  download: "Getting the compressor ready (first use only)…",
  compress: "Compressing your PDF…",
  convert: "Converting to Word…",
};

const WORD_STEPS: Record<ExportProgress["step"], string> = {
  ...STEPS,
  assemble: "Preparing your pages…",
  download: "Getting the converter ready (first use only)…",
};

type ChoiceProps = {
  name: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
};

function Choice({ name, label, hint, checked, disabled, onChange }: ChoiceProps) {
  return (
    <label
      className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${
        checked ? "border-brand bg-brand/5" : "border-line"
      } ${disabled ? "opacity-50" : "cursor-pointer"}`}
    >
      <input
        type="radio"
        name={name}
        className="shrink-0 accent-brand"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span>
        <span className={hint ? "block font-medium" : ""}>{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const { pages, sources, selected, markExported } = useWorkspace.getState();
  const [name, setName] = useState(() =>
    sources[pages[0].sourceId].name.replace(/\.(pdf|docx?)$/i, ""),
  );
  const [format, setFormat] = useState<"pdf" | "docx">("pdf");
  const [onlySelected, setOnlySelected] = useState(false);
  const [level, setLevel] = useState<CompressionLevel | "none">("none");
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ExportResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [found, setFound] = useState<Record<string, PdfFeatures>>({});
  const controller = useRef<AbortController | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const view = result ? "result" : progress ? "progress" : confirming ? "confirm" : "form";

  // Each view replaces the focused control, so move focus into the new one.
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    body.current?.querySelector<HTMLElement>("[data-focus]")?.focus();
  }, [view]);

  useEffect(() => {
    let active = true;
    for (const id of new Set(pages.map((p) => p.sourceId))) {
      pdfCoreEngine.features(sources[id].bytes).then(
        (features) => active && setFound((all) => ({ ...all, [id]: features })),
        () => {}, // The notice is advisory; exporting reports real problems.
      );
    }
    return () => {
      active = false;
    };
  }, [pages, sources]);

  useEffect(() => () => controller.current?.abort(), []);

  const chosen = onlySelected ? pages.filter((p) => selected.has(p.id)) : pages;
  const word = format === "docx";
  const usedIds = [...new Set(chosen.map((p) => p.sourceId))];
  const losses = word
    ? []
    : exportLosses(
        usedIds.map((id) => found[id] ?? { bookmarks: false, attachments: false, forms: false }),
        level,
      );
  const sourceSize = usedIds.reduce((sum, id) => sum + sources[id].bytes.length, 0);
  const fileName = `${
    name
      .trim()
      .replace(/\.(pdf|docx)$/i, "")
      .replace(/[\\/:*?"<>|]/g, "_") || "document"
  }.${format}`;

  async function run() {
    const current = new AbortController();
    controller.current = current;
    setConfirming(false);
    setError("");
    try {
      const options = { signal: current.signal, onProgress: setProgress };
      const output = word
        ? await exportWord({ core: pdfCoreEngine, word: pdfToWordEngine }, sources, chosen, options)
        : await exportPdf(
            { core: pdfCoreEngine, compression: pdfCompressionEngine },
            sources,
            chosen,
            level,
            options,
          );
      download(output.bytes, fileName, MIME[format]);
      markExported(pages);
      setResult(output);
    } catch (e) {
      if (!current.signal.aborted) setError(errorMessage(e));
    } finally {
      setProgress(null);
    }
  }

  const compressed = !word && level !== "none";
  const before = result && compressed ? result.assembledSize : sourceSize;
  const saved = result ? Math.round((1 - result.bytes.length / before) * 100) : 0;
  const percent =
    progress && "fraction" in progress && progress.fraction !== undefined
      ? Math.round(progress.fraction * 100)
      : undefined;
  const stepLabel = progress ? (word ? WORD_STEPS : STEPS)[progress.step] : "";

  return (
    <Modal
      label="Export"
      onClose={onClose}
      className="max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-xl bg-white shadow-2xl"
    >
      <div ref={body} className="p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-semibold">
            {!result ? "Export" : word ? "Your Word document is ready" : "Your PDF is ready"}
          </h2>
          <button type="button" className="btn-tool -mr-2" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {result ? (
          <div className="space-y-5 text-center">
            <CheckCircle2 size={48} className="mx-auto text-emerald-600" />
            <p role="status" className="font-medium break-all">
              <span className="sr-only">Download started: </span>
              {fileName}
            </p>
            <dl className="grid grid-cols-3 gap-2 rounded-lg bg-canvas p-3 text-sm">
              <div>
                <dt className="text-muted">Pages</dt>
                <dd className="font-semibold">{chosen.length}</dd>
              </div>
              <div>
                <dt className="text-muted">Original size</dt>
                <dd className="font-semibold">{formatSize(before)}</dd>
              </div>
              <div>
                <dt className="text-muted">New size</dt>
                <dd className="font-semibold">{formatSize(result.bytes.length)}</dd>
              </div>
            </dl>
            {compressed && (
              <p
                className={`text-sm ${result.keptOriginal ? "text-muted" : "font-medium text-emerald-700"}`}
              >
                {result.keptOriginal
                  ? "This file is already well optimized, so we kept it unchanged."
                  : saved > 0
                    ? `Your PDF is now ${saved}% smaller.`
                    : "Your PDF is slightly smaller."}
              </p>
            )}
            <button
              type="button"
              data-focus
              className="btn-primary w-full py-3"
              onClick={() => download(result.bytes, fileName, MIME[format])}
            >
              <Download size={18} /> Download again
            </button>
            <div className="flex gap-2">
              <button type="button" className="btn-tool flex-1" onClick={() => setResult(null)}>
                Change settings
              </button>
              <button type="button" className="btn-tool flex-1" onClick={onClose}>
                Back to editing
              </button>
            </div>
          </div>
        ) : progress ? (
          <div className="space-y-4 py-6 text-center">
            <p role="status" className="font-medium">
              {stepLabel}
            </p>
            <div
              role="progressbar"
              aria-label={stepLabel}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-2.5 overflow-hidden rounded-full bg-canvas"
            >
              <div
                className={`h-full rounded-full bg-brand ${percent === undefined ? "w-full animate-pulse opacity-60" : "transition-[width]"}`}
                style={percent === undefined ? undefined : { width: `${Math.max(percent, 3)}%` }}
              />
            </div>
            <p className="h-5 text-sm text-muted">{percent === undefined ? "" : `${percent}%`}</p>
            <button
              type="button"
              data-focus
              className="btn-tool border border-line px-6"
              onClick={() => controller.current?.abort()}
            >
              Cancel
            </button>
          </div>
        ) : confirming ? (
          <div className="space-y-4">
            <h3 className="flex items-center gap-2 font-semibold">
              <TriangleAlert size={20} className="text-amber-600" aria-hidden /> This is a large job
            </h3>
            <p className="text-sm text-muted">
              {word ? "Converting" : "Exporting"} {plural(chosen.length, "page")} (
              {formatSize(sourceSize)}) may take a while, and your browser could run out of memory.
              Exporting fewer pages at a time is safer.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                data-focus
                className="btn-tool border border-line px-4"
                onClick={() => setConfirming(false)}
              >
                Go back
              </button>
              <button
                type="button"
                className="btn-primary h-9 px-4 text-sm"
                onClick={() => void run()}
              >
                Continue anyway
              </button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (isLargeJob(sourceSize, chosen.length, word)) setConfirming(true);
              else void run();
            }}
          >
            <fieldset className="text-sm">
              <legend className="mb-1.5 font-medium">Format</legend>
              <div className="grid grid-cols-2 gap-2">
                <Choice
                  name="format"
                  label="PDF"
                  checked={!word}
                  onChange={() => setFormat("pdf")}
                />
                <Choice
                  name="format"
                  label="Word (.docx)"
                  checked={word}
                  onChange={() => setFormat("docx")}
                />
              </div>
            </fieldset>

            <label className="block text-sm font-medium">
              File name
              <span className="mt-1.5 flex items-center rounded-lg border border-line focus-within:border-ink">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  className="min-w-0 flex-1 bg-transparent px-3 py-2.5 font-normal outline-none"
                />
                <span className="pr-3 text-muted">.{format}</span>
              </span>
            </label>

            <fieldset className="space-y-2 text-sm">
              <legend className="mb-1.5 font-medium">Pages to export</legend>
              <Choice
                name="scope"
                label={`All pages (${pages.length})`}
                checked={!onlySelected}
                onChange={() => setOnlySelected(false)}
              />
              <Choice
                name="scope"
                label={`Selected pages only (${selected.size})`}
                checked={onlySelected}
                disabled={!selected.size}
                onChange={() => setOnlySelected(true)}
              />
            </fieldset>

            <div>
              {word ? (
                <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                  <TriangleAlert size={18} className="mt-0.5 shrink-0 text-amber-700" />
                  <p>
                    Conversion to Word is approximate, so the layout may look different. Text in
                    scanned pages stays an image and can't be edited.
                  </p>
                </div>
              ) : (
                <fieldset className="text-sm">
                  <legend className="mb-1.5 font-medium">Compression</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {LEVELS.map((l) => (
                      <Choice
                        key={l.value}
                        name="compression"
                        label={l.label}
                        hint={l.hint}
                        checked={level === l.value}
                        onChange={() => setLevel(l.value)}
                      />
                    ))}
                  </div>
                </fieldset>
              )}

              <div aria-live="polite">
                {losses.length > 0 && (
                  <div className="mt-5 flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                    <TriangleAlert
                      size={18}
                      className="mt-0.5 shrink-0 text-amber-700"
                      aria-hidden
                    />
                    <div className="space-y-1">
                      {losses.map((loss) => (
                        <p key={loss}>{loss}</p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                {error}
              </p>
            )}

            <button type="submit" data-focus className="btn-primary w-full py-3">
              <Download size={18} /> Download {plural(chosen.length, "page")}
            </button>
          </form>
        )}
      </div>
    </Modal>
  );
}
