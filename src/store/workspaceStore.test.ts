import { beforeEach, describe, expect, it } from "vite-plus/test";
import type { SourceDoc } from "../types/workspace.ts";
import { hasUnexportedChanges, initialState, reorder, useWorkspace } from "./workspaceStore.ts";

const doc = (id: string, pageCount: number): SourceDoc => ({
  id,
  name: `${id}.pdf`,
  bytes: new Uint8Array([1, 2, 3]),
  pageCount,
});
const store = () => useWorkspace.getState();
const order = () =>
  store()
    .pages.map((p) => `${p.sourceId}${p.pageIndex + 1}`)
    .join(" ");
const id = (i: number) => store().pages[i].id;
const selection = () => store().pages.flatMap((p, i) => (store().selected.has(p.id) ? [i] : []));

beforeEach(() => {
  useWorkspace.setState(initialState);
  store().addSources([doc("a", 3), doc("b", 2)]);
});

describe("editing", () => {
  it("adds pages at the end or at a given position", () => {
    expect(order()).toBe("a1 a2 a3 b1 b2");
    store().addSources([doc("c", 2)], 1);
    expect(order()).toBe("a1 c1 c2 a2 a3 b1 b2");
  });

  it("moves one or several pages", () => {
    store().movePages([id(0)], 3);
    expect(order()).toBe("a2 a3 a1 b1 b2");
    store().movePages([id(1), id(4)], 0);
    expect(order()).toBe("a3 b2 a2 a1 b1");
    store().movePages([id(0)], 5);
    expect(order()).toBe("b2 a2 a1 b1 a3");
  });

  it("keeps order when reordering in place", () => {
    const pages = store().pages;
    expect(reorder(pages, new Set([id(2)]), 2)).toEqual(pages);
    expect(reorder(pages, new Set([id(2)]), 3)).toEqual(pages);
  });

  it("nudges the selection and stops at the edges", () => {
    store().select(id(1));
    store().moveSelectedBy(-1);
    store().moveSelectedBy(-1);
    expect(order()).toBe("a2 a1 a3 b1 b2");
    store().moveSelectedBy(1);
    expect(order()).toBe("a1 a2 a3 b1 b2");
  });

  it("rotates in both directions and wraps around", () => {
    store().select(id(0));
    store().rotateSelected(-90);
    expect(store().pages[0].rotation).toBe(270);
    store().rotateSelected(90);
    store().rotateSelected(90);
    expect(store().pages[0].rotation).toBe(90);
    expect(store().pages[1].rotation).toBe(0);
  });

  it("duplicates after each original and selects the copies", () => {
    store().select(id(0));
    store().rotateSelected(90);
    store().select(id(3), "toggle");
    store().duplicateSelected();
    expect(order()).toBe("a1 a1 a2 a3 b1 b1 b2");
    expect(store().pages[1].rotation).toBe(90);
    expect(selection()).toEqual([1, 5]);
  });

  it("edits a single page without touching the selection", () => {
    store().select(id(0));
    store().rotateSelected(90, id(1));
    expect(
      store()
        .pages.map((p) => p.rotation)
        .slice(0, 2),
    ).toEqual([0, 90]);
    store().duplicateSelected(id(1));
    expect(order()).toBe("a1 a2 a2 a3 b1 b2");
    store().deleteSelected(id(3));
    expect(order()).toBe("a1 a2 a2 b1 b2");
    expect(selection()).toEqual([0]);
  });

  it("deletes the selection and whole sources", () => {
    store().select(id(1));
    store().deleteSelected();
    expect(order()).toBe("a1 a3 b1 b2");
    expect(selection()).toEqual([]);
    store().removeSource("b");
    expect(order()).toBe("a1 a3");
    expect(store().sources.b).toBeDefined();
  });
});

describe("history", () => {
  const edits: [string, () => void][] = [
    ["add", () => store().addSources([doc("c", 1)])],
    ["move", () => store().movePages([id(0)], 4)],
    ["nudge", () => store().moveSelectedBy(1)],
    ["delete", () => store().deleteSelected()],
    ["rotate", () => store().rotateSelected(90)],
    ["duplicate", () => store().duplicateSelected()],
    ["remove source", () => store().removeSource("a")],
    ["clear", () => store().clear()],
  ];

  it.each(edits)("undoes and redoes %s", (_, edit) => {
    store().select(id(1));
    const before = store().pages;
    edit();
    const after = store().pages;
    expect(after).not.toEqual(before);
    store().undo();
    expect(store().pages).toEqual(before);
    store().redo();
    expect(store().pages).toEqual(after);
  });

  it("ignores edits that change nothing", () => {
    store().deleteSelected();
    store().rotateSelected(90);
    store().movePages([id(0)], 0);
    expect(store().past).toHaveLength(1);
  });

  it("drops the redo stack after a new edit", () => {
    store().removeSource("a");
    store().undo();
    store().removeSource("b");
    expect(store().future).toHaveLength(0);
  });

  it("tracks unexported changes", () => {
    expect(hasUnexportedChanges(store())).toBe(true);
    store().markExported(store().pages);
    expect(hasUnexportedChanges(store())).toBe(false);
    store().removeSource("a");
    expect(hasUnexportedChanges(store())).toBe(true);
    store().undo();
    expect(hasUnexportedChanges(store())).toBe(false);
  });
});

describe("selection", () => {
  it("replaces, toggles and extends", () => {
    store().select(id(1));
    store().select(id(3), "range");
    expect(selection()).toEqual([1, 2, 3]);
    store().select(id(0), "range");
    expect(selection()).toEqual([0, 1]);
    store().select(id(4), "toggle");
    store().select(id(0), "toggle");
    expect(selection()).toEqual([1, 4]);
    store().select(id(2));
    expect(selection()).toEqual([2]);
  });

  it("selects all, by source, and clears", () => {
    store().selectAll();
    expect(selection()).toHaveLength(5);
    store().selectSource("b");
    expect(selection()).toEqual([3, 4]);
    store().clearSelection();
    expect(selection()).toEqual([]);
  });
});
