import { create } from "zustand";
import type { PageRef, SourceDoc, Workspace } from "../types/workspace.ts";

type Command = {
  label: string;
  apply: (pages: PageRef[]) => PageRef[];
  revert: (pages: PageRef[]) => PageRef[];
};

export type SelectMode = "replace" | "toggle" | "range";

type State = Workspace & {
  selected: Set<string>;
  anchor: string | null;
  past: Command[];
  future: Command[];
  /** The page list as it was at the last export. */
  exported: PageRef[] | null;

  addSources: (sources: SourceDoc[], index?: number) => void;
  movePages: (ids: Iterable<string>, toIndex: number) => void;
  moveSelectedBy: (delta: -1 | 1) => void;
  /** These three act on the selection, or only on `pageId` when given. */
  deleteSelected: (pageId?: string) => void;
  rotateSelected: (delta: 90 | -90, pageId?: string) => void;
  duplicateSelected: (pageId?: string) => void;
  removeSource: (sourceId: string) => void;
  clear: () => void;
  undo: () => void;
  redo: () => void;
  select: (id: string, mode?: SelectMode) => void;
  selectAll: () => void;
  selectSource: (sourceId: string) => void;
  clearSelection: () => void;
  markExported: (pages: PageRef[]) => void;
};

export const hasUnexportedChanges = (s: State) => s.pages.length > 0 && s.pages !== s.exported;

const newId = () => crypto.randomUUID();

/** Moves `ids` as a block so they land before the page currently at `toIndex`. */
export function reorder(pages: PageRef[], ids: Set<string>, toIndex: number): PageRef[] {
  const before = pages.slice(0, toIndex).filter((p) => !ids.has(p.id));
  const after = pages.slice(toIndex).filter((p) => !ids.has(p.id));
  return [...before, ...pages.filter((p) => ids.has(p.id)), ...after];
}

function rotate(rotation: PageRef["rotation"], delta: number) {
  return ((rotation + delta + 360) % 360) as PageRef["rotation"];
}

function keepExisting(selected: Set<string>, pages: PageRef[]) {
  return new Set(pages.filter((p) => selected.has(p.id)).map((p) => p.id));
}

export const initialState = {
  sources: {},
  pages: [] as PageRef[],
  selected: new Set<string>(),
  anchor: null,
  past: [] as Command[],
  future: [] as Command[],
  exported: null,
};

export const useWorkspace = create<State>()((set, get) => {
  /** Records an edit. `edit` receives the page list and returns the new one. */
  function execute(label: string, edit: (pages: PageRef[]) => PageRef[], selected?: Set<string>) {
    const state = get();
    const before = state.pages;
    const after = edit(before);
    if (after.length === before.length && after.every((p, i) => p === before[i])) return;
    const command: Command = { label, apply: () => after, revert: () => before };
    set({
      pages: command.apply(before),
      past: [...state.past, command],
      future: [],
      selected: keepExisting(selected ?? state.selected, after),
    });
  }

  const targets = (pageId?: string) => (pageId ? new Set([pageId]) : get().selected);

  return {
    ...initialState,

    addSources(sources, index) {
      if (!sources.length) return;
      // Sources outlive their pages so that undo can bring those pages back.
      set((s) => ({
        sources: { ...s.sources, ...Object.fromEntries(sources.map((d) => [d.id, d])) },
      }));
      const added = sources.flatMap((doc) =>
        Array.from({ length: doc.pageCount }, (_, pageIndex): PageRef => ({
          id: newId(),
          sourceId: doc.id,
          pageIndex,
          rotation: 0,
        })),
      );
      execute("Add files", (pages) => {
        const at = index ?? pages.length;
        return [...pages.slice(0, at), ...added, ...pages.slice(at)];
      });
    },

    movePages(ids, toIndex) {
      const moving = new Set(ids);
      execute("Move pages", (pages) => reorder(pages, moving, toIndex));
    },

    moveSelectedBy(delta) {
      const { pages, selected } = get();
      const first = pages.findIndex((p) => selected.has(p.id));
      if (first === -1) return;
      const last = pages.findLastIndex((p) => selected.has(p.id));
      const target = delta < 0 ? Math.max(0, first - 1) : Math.min(pages.length, last + 2);
      execute("Move pages", (list) => reorder(list, selected, target));
    },

    deleteSelected(pageId) {
      const selected = targets(pageId);
      execute("Delete pages", (pages) => pages.filter((p) => !selected.has(p.id)));
    },

    rotateSelected(delta, pageId) {
      const selected = targets(pageId);
      execute("Rotate pages", (pages) =>
        pages.map((p) => (selected.has(p.id) ? { ...p, rotation: rotate(p.rotation, delta) } : p)),
      );
    },

    duplicateSelected(pageId) {
      const selected = targets(pageId);
      const copies = new Set<string>();
      execute(
        "Duplicate pages",
        (pages) =>
          pages.flatMap((p) => {
            if (!selected.has(p.id)) return [p];
            const copy = { ...p, id: newId() };
            copies.add(copy.id);
            return [p, copy];
          }),
        pageId ? undefined : copies,
      );
    },

    removeSource(sourceId) {
      execute("Remove file", (pages) => pages.filter((p) => p.sourceId !== sourceId));
    },

    clear() {
      execute("Remove all pages", () => []);
    },

    undo() {
      const { past, future, pages, selected } = get();
      const command = past.at(-1);
      if (!command) return;
      const next = command.revert(pages);
      set({
        pages: next,
        past: past.slice(0, -1),
        future: [command, ...future],
        selected: keepExisting(selected, next),
      });
    },

    redo() {
      const { past, future, pages, selected } = get();
      const command = future[0];
      if (!command) return;
      const next = command.apply(pages);
      set({
        pages: next,
        past: [...past, command],
        future: future.slice(1),
        selected: keepExisting(selected, next),
      });
    },

    select(id, mode = "replace") {
      const { pages, selected, anchor } = get();
      if (mode === "toggle") {
        const next = new Set(selected);
        if (!next.delete(id)) next.add(id);
        set({ selected: next, anchor: id });
        return;
      }
      const from = pages.findIndex((p) => p.id === anchor);
      if (mode === "range" && from !== -1) {
        const to = pages.findIndex((p) => p.id === id);
        const range = pages.slice(Math.min(from, to), Math.max(from, to) + 1);
        set({ selected: new Set(range.map((p) => p.id)) });
        return;
      }
      set({ selected: new Set([id]), anchor: id });
    },

    selectAll() {
      set((s) => ({ selected: new Set(s.pages.map((p) => p.id)) }));
    },

    selectSource(sourceId) {
      set((s) => ({
        selected: new Set(s.pages.filter((p) => p.sourceId === sourceId).map((p) => p.id)),
      }));
    },

    clearSelection() {
      set({ selected: new Set(), anchor: null });
    },

    markExported(pages) {
      set({ exported: pages });
    },
  };
});
