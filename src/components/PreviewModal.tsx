import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useWorkspace } from "../store/workspaceStore.ts";
import { Modal } from "./Modal.tsx";
import { PageCanvas } from "./PageCanvas.tsx";

const nav =
  "flex size-11 shrink-0 items-center justify-center rounded-full bg-white shadow hover:text-brand aria-disabled:opacity-30";

export function PreviewModal({ id, onClose }: { id: string; onClose: () => void }) {
  const pages = useWorkspace((s) => s.pages);
  const sources = useWorkspace((s) => s.sources);
  const [index, setIndex] = useState(() => pages.findIndex((p) => p.id === id));
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => {
    const resize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  const page = pages[index];
  if (!page) return null;
  const source = sources[page.sourceId];
  const go = (delta: number) => setIndex((i) => Math.max(0, Math.min(pages.length - 1, i + delta)));
  const narrow = view.w < 640;

  return (
    <Modal
      label="Page preview"
      onClose={onClose}
      className="max-h-none max-w-none overflow-visible bg-transparent"
    >
      <div
        className="flex flex-col items-center gap-3"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(-1);
          if (e.key === "ArrowRight") go(1);
        }}
      >
        <div className="flex w-full max-w-3xl min-w-0 items-center gap-3 rounded-lg bg-white py-1.5 pr-1.5 pl-4 text-sm">
          <span aria-live="polite" className="w-0 flex-1 truncate">
            <strong>
              {index + 1} / {pages.length}
            </strong>
            <span className="text-muted">
              {" "}
              · {source.name}, page {page.pageIndex + 1}
            </span>
          </span>
          <button type="button" className="btn-tool" aria-label="Close preview" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className={`flex items-center gap-3 ${narrow ? "flex-wrap justify-center" : ""}`}>
          <button
            type="button"
            className={`${nav} ${narrow ? "order-2" : ""}`}
            aria-label="Previous page"
            aria-disabled={index === 0}
            onClick={() => go(-1)}
          >
            <ChevronLeft />
          </button>
          <div role="img" aria-label={`Preview of page ${index + 1}`}>
            <PageCanvas
              key={page.id}
              source={source}
              page={page}
              width={Math.max(200, view.w - (narrow ? 32 : 160))}
              height={Math.max(200, view.h - (narrow ? 170 : 110))}
            />
          </div>
          <button
            type="button"
            className={`${nav} ${narrow ? "order-3" : ""}`}
            aria-label="Next page"
            aria-disabled={index === pages.length - 1}
            onClick={() => go(1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
    </Modal>
  );
}
