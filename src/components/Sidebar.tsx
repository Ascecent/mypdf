import { ArrowRight, Info, X } from "lucide-react";
import { useWorkspace } from "../store/workspaceStore.ts";
import { formatSize, plural } from "../utils/format.ts";

export function Sidebar({
  colors,
  onExport,
  onAbout,
}: {
  colors: Record<string, string>;
  onExport: () => void;
  onAbout: () => void;
}) {
  const s = useWorkspace();
  const counts = new Map<string, number>();
  for (const p of s.pages) counts.set(p.sourceId, (counts.get(p.sourceId) ?? 0) + 1);
  const files = Object.values(s.sources).filter((d) => counts.has(d.id));
  const allSelected = s.selected.size === s.pages.length;

  return (
    <aside
      aria-label="Summary"
      className="flex shrink-0 flex-col border-t border-line bg-white md:w-80 md:border-t-0 md:border-l lg:w-96"
    >
      <h1 className="hidden border-b border-line py-5 text-center text-2xl font-semibold md:block">
        Edit PDF
      </h1>
      <div className="max-h-48 flex-1 space-y-5 overflow-y-auto p-4 md:max-h-none md:p-5">
        <div className="hidden gap-3 rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm text-sky-950 md:flex">
          <Info size={18} className="mt-0.5 shrink-0 text-sky-600" />
          <p>
            Drag pages to change their order. Click a page to select it, hold Shift or Ctrl to
            select several, and double-click for a closer look.
          </p>
        </div>

        <div className="flex items-center justify-between text-sm">
          <p aria-live="polite">
            <strong>{plural(s.pages.length, "page")}</strong>
            {s.selected.size > 0 && (
              <span className="text-muted"> · {s.selected.size} selected</span>
            )}
          </p>
          <button
            type="button"
            className="font-medium text-brand hover:underline"
            onClick={allSelected ? s.clearSelection : s.selectAll}
          >
            {allSelected ? "Clear selection" : "Select all"}
          </button>
        </div>

        <section>
          <h2 className="mb-2 text-sm font-semibold">Files</h2>
          <ul className="space-y-2">
            {files.map((file) => (
              <li key={file.id} className="flex items-center rounded-lg border border-line">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-l-lg p-2.5 text-left hover:bg-canvas"
                  title="Select this file's pages"
                  aria-label={`Select pages from ${file.name}`}
                  onClick={() => s.selectSource(file.id)}
                >
                  <span className={`h-8 w-1.5 shrink-0 rounded-full ${colors[file.id]}`} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{file.name}</span>
                    <span className="block text-xs text-muted">
                      {plural(counts.get(file.id)!, "page")} · {formatSize(file.bytes.length)}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="btn-tool mr-1 hover:text-brand"
                  aria-label={`Remove ${file.name}`}
                  title="Remove all pages from this file"
                  onClick={() => s.removeSource(file.id)}
                >
                  <X size={18} />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <details className="hidden text-sm md:block">
          <summary className="cursor-pointer font-semibold">Keyboard shortcuts</summary>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-muted">
            {[
              ["Arrows", "Move between pages"],
              ["Space", "Select or deselect"],
              ["Shift + arrows", "Select a range"],
              ["Ctrl/⌘ + A", "Select all"],
              ["Alt + arrows", "Move selected pages"],
              ["R", "Rotate right"],
              ["Shift + R", "Rotate left"],
              ["Ctrl/⌘ + D", "Duplicate selected pages"],
              ["Delete", "Delete selected pages"],
              ["Enter", "Preview"],
              ["Ctrl/⌘ + Z", "Undo"],
              ["Ctrl/⌘ + Shift + Z", "Redo"],
              ["Esc", "Clear selection"],
            ].map(([key, action]) => (
              <div key={key} className="contents">
                <dt className="font-medium text-ink">{key}</dt>
                <dd>{action}</dd>
              </div>
            ))}
          </dl>
        </details>

        <button
          type="button"
          className="text-xs text-muted underline hover:text-ink"
          onClick={onAbout}
        >
          License and source code
        </button>
      </div>
      <div className="border-t border-line p-3 md:border-0 md:p-5">
        <button
          type="button"
          className="btn-primary w-full py-3 text-lg md:py-5 md:text-2xl"
          onClick={onExport}
        >
          Export <ArrowRight />
        </button>
      </div>
    </aside>
  );
}
