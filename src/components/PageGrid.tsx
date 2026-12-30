import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, Copy, Maximize2, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { useWorkspace } from "../store/workspaceStore.ts";
import type { PageRef, SourceDoc } from "../types/workspace.ts";
import { PageCanvas } from "./PageCanvas.tsx";

const GAP = 16;
const PAD = 24;
const CAPTION = 84; // file name plus the action row
const CARD_PAD = 12;

export const SOURCE_COLORS = [
  "bg-sky-600",
  "bg-emerald-600",
  "bg-amber-500",
  "bg-fuchsia-600",
  "bg-indigo-500",
  "bg-orange-600",
];

const quiet = () => undefined;
const silent = {
  onDragStart: quiet,
  onDragOver: quiet,
  onDragEnd: quiet,
  onDragCancel: quiet,
};

type CardProps = {
  page: PageRef;
  source: SourceDoc;
  color: string;
  index: number;
  total: number;
  width: number;
  height: number;
  selected: boolean;
  focusable: boolean;
  dimmed: boolean;
  marker: "before" | "after" | null;
  onFocus: () => void;
  onPreview: () => void;
};

function PageCard(props: CardProps) {
  const { page, source, color, index, total, width, height, selected, marker } = props;
  const select = useWorkspace((s) => s.select);
  const { setNodeRef, listeners } = useDraggable({ id: page.id });
  const thumbW = width - CARD_PAD * 2;
  const thumbH = height - CARD_PAD * 2 - CAPTION;
  const store = useWorkspace.getState;
  const actions = [
    { icon: RotateCcw, label: "Rotate left", run: () => store().rotateSelected(-90, page.id) },
    { icon: RotateCw, label: "Rotate right", run: () => store().rotateSelected(90, page.id) },
    { icon: Copy, label: "Duplicate", run: () => store().duplicateSelected(page.id) },
    { icon: Trash2, label: "Delete", run: () => store().deleteSelected(page.id) },
  ];

  return (
    <div role="presentation" className="relative" style={{ width, height }}>
      {marker && (
        <div
          aria-hidden
          className={`absolute inset-y-0 w-1 rounded-full bg-brand ${marker === "before" ? "-left-2.5" : "-right-2.5"}`}
        />
      )}
      <div
        ref={setNodeRef}
        {...listeners}
        id={`page-${page.id}`}
        role="option"
        aria-selected={selected}
        aria-setsize={total}
        aria-posinset={index + 1}
        aria-label={`Page ${index + 1}, ${source.name}, page ${page.pageIndex + 1}${page.rotation ? `, rotated ${page.rotation} degrees` : ""}`}
        tabIndex={props.focusable ? 0 : -1}
        onFocus={props.onFocus}
        onClick={(e) =>
          select(page.id, e.shiftKey ? "range" : e.ctrlKey || e.metaKey ? "toggle" : "replace")
        }
        onDoubleClick={props.onPreview}
        onContextMenu={(e) => e.preventDefault()}
        className={`group relative flex h-full touch-manipulation flex-col rounded-lg bg-white p-3 shadow-sm select-none [-webkit-touch-callout:none] ${
          selected ? "ring-2 ring-brand" : "ring-1 ring-line hover:ring-ink/40"
        } ${props.dimmed ? "opacity-40" : ""}`}
      >
        <PageCanvas source={source} page={page} width={thumbW} height={thumbH} />
        <div className="mt-auto flex h-9 items-center gap-2 text-xs">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-canvas font-semibold">
            {index + 1}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="flex items-center gap-1.5">
              <span className={`size-2 shrink-0 rounded-full ${color}`} />
              <span className="truncate font-medium" title={source.name}>
                {source.name}
              </span>
            </span>
            <span className="block text-muted">Page {page.pageIndex + 1}</span>
          </span>
        </div>
        {/* Mouse and touch shortcuts; keyboard users have the toolbar and hotkeys. */}
        <div
          aria-hidden
          className="-mx-1.5 -mb-1.5 mt-2 flex justify-between border-t border-line pt-1.5"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
        >
          {actions.map(({ icon: Icon, label, run }) => (
            <button
              key={label}
              type="button"
              tabIndex={-1}
              title={`${label} (this page)`}
              onClick={run}
              className="flex size-8 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-brand"
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          title="Select"
          onClick={(e) => {
            e.stopPropagation();
            select(page.id, "toggle");
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          className={`absolute top-2 left-2 flex size-6 items-center justify-center rounded-full border ${
            selected
              ? "border-brand bg-brand text-white"
              : "border-line bg-white text-transparent shadow-sm pointer-fine:opacity-0 group-hover:opacity-100 hover:text-muted"
          }`}
        >
          <Check size={14} strokeWidth={3} />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          title="Preview"
          onClick={(e) => {
            e.stopPropagation();
            props.onPreview();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full border border-line bg-white shadow-sm pointer-fine:opacity-0 group-hover:opacity-100 hover:text-brand"
        >
          <Maximize2 size={14} />
        </button>
      </div>
    </div>
  );
}

type Props = {
  colors: Record<string, string>;
  onPreview: (id: string) => void;
  onDropFiles: (files: File[], index: number) => void;
};

export function PageGrid({ colors, onPreview, onDropFiles }: Props) {
  const pages = useWorkspace((s) => s.pages);
  const sources = useWorkspace((s) => s.sources);
  const selected = useWorkspace((s) => s.selected);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const [focused, setFocused] = useState(0);
  const [dragging, setDragging] = useState<Set<string> | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const pendingFocus = useRef(false);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);

  const usable = Math.max(0, available - PAD * 2);
  const columns = Math.max(2, Math.floor((usable + GAP) / (180 + GAP)));
  const cardW = Math.min(200, Math.floor((usable - GAP * (columns - 1)) / columns));
  const cardH = Math.round((cardW - CARD_PAD * 2) * 1.15) + CARD_PAD * 2 + CAPTION;
  const gridW = columns * cardW + (columns - 1) * GAP;
  const rows = Math.ceil(pages.length / columns);
  const active = Math.min(focused, pages.length - 1);

  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => scroller.current,
    estimateSize: () => cardH + GAP,
    overscan: 2,
    paddingStart: PAD,
    paddingEnd: PAD,
  });
  useEffect(() => virtualizer.measure(), [virtualizer, cardH]);

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    const id = pages[active]?.id;
    if (!id) return;
    virtualizer.scrollToIndex(Math.floor(active / columns));
    const node = document.getElementById(`page-${id}`);
    if (node) node.focus({ preventScroll: true });
    else requestAnimationFrame(() => document.getElementById(`page-${id}`)?.focus());
  }, [active, pages, columns, virtualizer]);

  /** Insertion index for a point in viewport coordinates. */
  function indexAt(x: number, y: number) {
    const rect = inner.current!.getBoundingClientRect();
    const row = Math.floor((y - rect.top - PAD + GAP / 2) / (cardH + GAP));
    if (row < 0) return 0;
    if (row >= rows) return pages.length;
    const col = Math.round((x - rect.left + GAP / 2) / (cardW + GAP));
    return Math.min(pages.length, row * columns + Math.max(0, Math.min(columns, col)));
  }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  // Track the raw pointer position, because dnd-kit's delta is shifted by scrolling.
  const pointer = useRef({ x: 0, y: 0 });
  const indexAtRef = useRef(indexAt);
  useEffect(() => {
    indexAtRef.current = indexAt;
  });
  useEffect(() => {
    if (!dragging) return;
    const update = () => setTarget(indexAtRef.current(pointer.current.x, pointer.current.y));
    const track = (e: MouseEvent | TouchEvent) => {
      const point = "touches" in e ? e.touches[0] : e;
      pointer.current = { x: point.clientX, y: point.clientY };
      update();
    };
    const element = scroller.current!;
    window.addEventListener("mousemove", track, true);
    window.addEventListener("touchmove", track, true);
    element.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("mousemove", track, true);
      window.removeEventListener("touchmove", track, true);
      element.removeEventListener("scroll", update);
    };
  }, [dragging]);

  function endDrag() {
    setDragging(null);
    setTarget(null);
  }

  function onKeyDown(e: KeyboardEvent) {
    const store = useWorkspace.getState();
    const page = pages[active];
    if (!page) return;
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -columns,
      ArrowDown: columns,
      Home: -active,
      End: pages.length - 1 - active,
    };
    if (e.key in steps) {
      e.preventDefault();
      if (e.altKey) {
        if (!selected.has(page.id)) store.select(page.id);
        store.moveSelectedBy(steps[e.key] < 0 ? -1 : 1);
        const moved = useWorkspace.getState().pages;
        pendingFocus.current = moved !== pages;
        setFocused(moved.findIndex((p) => p.id === page.id));
        return;
      }
      const next = Math.max(0, Math.min(pages.length - 1, active + steps[e.key]));
      if (e.shiftKey) {
        if (!store.anchor) store.select(page.id);
        store.select(pages[next].id, "range");
      }
      pendingFocus.current = true;
      setFocused(next);
      if (next === active) pendingFocus.current = false;
    } else if (e.key === " ") {
      e.preventDefault();
      store.select(page.id, e.shiftKey ? "range" : "toggle");
    } else if (e.key === "Enter") {
      e.preventDefault();
      onPreview(page.id);
    } else if ((e.key === "Delete" || e.key === "Backspace") && selected.size) {
      pendingFocus.current = true;
    } else if (!selected.size && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // With nothing selected, these act on the focused page.
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        pendingFocus.current = true;
        store.deleteSelected(page.id);
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        store.rotateSelected(e.shiftKey ? -90 : 90, page.id);
      }
    } else if (!selected.size && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      store.duplicateSelected(page.id);
    }
  }

  const visibleRows = virtualizer.getVirtualItems();
  const activeRow = Math.floor(active / columns);
  // Keep one rendered card tabbable when the focused one has scrolled away.
  const tabbable =
    visibleRows.length && !visibleRows.some((r) => r.index === activeRow)
      ? Math.min(pages.length - 1, (visibleRows[0].index + 2) * columns)
      : active;

  const isFileDrag = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const dragged = dragging ? pages.find((p) => dragging.has(p.id)) : undefined;

  return (
    <DndContext
      sensors={sensors}
      // Edits are announced by the app; dnd-kit would read out internal ids.
      accessibility={{ announcements: silent, screenReaderInstructions: { draggable: "" } }}
      onDragStart={({ active: item, activatorEvent }) => {
        const id = String(item.id);
        const start =
          "touches" in activatorEvent
            ? (activatorEvent as TouchEvent).touches[0]
            : (activatorEvent as MouseEvent);
        pointer.current = { x: start.clientX, y: start.clientY };
        setDragging(selected.has(id) ? new Set(selected) : new Set([id]));
      }}
      onDragCancel={endDrag}
      onDragEnd={() => {
        if (dragging) {
          const to = indexAt(pointer.current.x, pointer.current.y);
          useWorkspace.getState().movePages(dragging, to);
        }
        endDrag();
      }}
    >
      <div
        ref={scroller}
        className="h-full overflow-y-auto"
        onClick={(e) => {
          if (!(e.target as Element).closest('[role="option"]')) {
            useWorkspace.getState().clearSelection();
          }
        }}
        onDragOver={(e) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          setTarget(indexAt(e.clientX, e.clientY));
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTarget(null);
        }}
        onDrop={(e) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          e.stopPropagation();
          setTarget(null);
          onDropFiles(Array.from(e.dataTransfer.files), indexAt(e.clientX, e.clientY));
        }}
      >
        <div
          ref={inner}
          role="listbox"
          aria-label="Pages"
          aria-multiselectable
          aria-describedby="grid-help"
          onKeyDown={onKeyDown}
          className="relative mx-auto"
          style={{ width: gridW, height: virtualizer.getTotalSize() }}
        >
          {cardW > 0 &&
            visibleRows.map((row) =>
              pages.slice(row.index * columns, (row.index + 1) * columns).map((page, col) => {
                const index = row.index * columns + col;
                const last = index === pages.length - 1;
                return (
                  <div
                    key={page.id}
                    role="presentation"
                    className="absolute top-0 left-0"
                    style={{ transform: `translate(${col * (cardW + GAP)}px, ${row.start}px)` }}
                  >
                    <PageCard
                      page={page}
                      source={sources[page.sourceId]}
                      color={colors[page.sourceId]}
                      index={index}
                      total={pages.length}
                      width={cardW}
                      height={cardH}
                      selected={selected.has(page.id)}
                      focusable={index === tabbable}
                      dimmed={dragging?.has(page.id) ?? false}
                      marker={
                        target === index
                          ? "before"
                          : last && target === pages.length
                            ? "after"
                            : null
                      }
                      onFocus={() => setFocused(index)}
                      onPreview={() => onPreview(page.id)}
                    />
                  </div>
                );
              }),
            )}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && dragging && (
          <div className="relative flex h-full items-center justify-center rounded-lg bg-white shadow-xl ring-2 ring-brand">
            <PageCanvas
              source={sources[dragged.sourceId]}
              page={dragged}
              width={cardW - CARD_PAD * 2}
              height={cardH - CARD_PAD * 2 - CAPTION}
            />
            {dragging.size > 1 && (
              <span className="absolute -top-3 -right-3 flex size-8 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">
                {dragging.size}
              </span>
            )}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
