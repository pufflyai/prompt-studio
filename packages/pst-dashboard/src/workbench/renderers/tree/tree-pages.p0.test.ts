import { expect, test } from "bun:test";
import type { TreeNodePage, TreeViewSection } from "../../model";
import { createTreePages, treeSections } from "./tree-pages";

test("later pages extend existing resource groups and introduce new types", async () => {
  const first = { id: "pr-1", label: "First pull request" };
  const sections: TreeViewSection[] = [
    {
      id: "resources",
      groupsAsSections: true,
      defaultExpanded: true,
      nodes: [{ id: "pull-requests", label: "Pull requests", children: [first] }],
      nextPage: async () => ({
        nodes: [
          {
            id: "pull-requests",
            label: "Pull requests",
            children: [first, { id: "pr-2", label: "Second pull request" }],
          },
          { id: "notes", label: "Notes", children: [{ id: "note-1", label: "Checklist" }] },
        ],
      }),
    },
  ];
  const pages = createTreePages(new AbortController().signal, () => {});
  const initial = treeSections(pages.sections(sections));
  expect(initial.map(({ id }) => id)).toEqual(["pull-requests", "resources"]);
  expect(initial[0]).toMatchObject({
    label: "Pull requests",
    collapsible: true,
    defaultExpanded: true,
    nodes: [first],
  });
  await initial[1]!.pagination!.loadMore();
  const shown = treeSections(pages.sections(sections));
  expect(shown.map(({ id }) => id)).toEqual(["pull-requests", "notes"]);
  expect(shown.map(({ nodes }) => nodes.length)).toEqual([2, 1]);
  const groups = pages.sections(sections)[0]!.nodes;
  expect(groups.map((group) => group.id)).toEqual(["pull-requests", "notes"]);
  expect(groups[0]!.children!.map((node) => node.id)).toEqual(["pr-1", "pr-2"]);
  expect(groups[0]!.children![0]).toBe(first);
});

test("visible collections append siblings once, retain rows on failure, and retry the same page", async () => {
  let finish!: (page: TreeNodePage) => void;
  let calls = 0;
  const first = { id: "one", label: "One" };
  let fail = true;
  const sections: TreeViewSection[] = [
    {
      id: "history",
      nodes: [first],
      nextPage: () => {
        calls++;
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    },
  ];
  const controller = new AbortController();
  const pages = createTreePages(controller.signal, () => {});
  const read = () => pages.sections(sections)[0]!;
  const pending = read().pagination!.loadMore();
  await read().pagination!.loadMore();
  expect(calls).toBe(1);
  expect(read().pagination!.loading).toBe(true);
  finish({
    nodes: [first, { id: "two", label: "Two" }],
    nextPage: async () => {
      if (fail) throw new Error("Offline");
      return { nodes: [{ id: "three", label: "Three" }] };
    },
  });
  await pending;
  expect(read().nodes.map((node) => node.id)).toEqual(["one", "two"]);
  expect(read().nodes[0]).toBe(first);
  await read().pagination!.loadMore();
  expect(read().pagination!.error).toBe("Offline");
  expect(read().nodes).toHaveLength(2);
  fail = false;
  await read().pagination!.loadMore();
  expect(read().nodes.map((node) => node.id)).toEqual(["one", "two", "three"]);
  expect(read().pagination).toBeUndefined();
});

test("replacing a snapshot aborts pending pages and ignores late responses", async () => {
  let finish!: (page: TreeNodePage) => void;
  let signal!: AbortSignal;
  let updates = 0;
  const sections: TreeViewSection[] = [
    {
      id: "workspace",
      nodes: [
        {
          id: "group",
          label: "Sessions",
          children: [],
          nextPage: (input) => {
            signal = input;
            return new Promise((resolve) => {
              finish = resolve;
            });
          },
        },
      ],
    },
  ];
  const controller = new AbortController();
  const pages = createTreePages(controller.signal, () => updates++);
  const pending = pages.sections(sections)[0]!.nodes[0]!.pagination!.loadMore();
  controller.abort();
  expect(signal.aborted).toBe(true);
  const before = updates;
  finish({ nodes: [{ id: "stale", label: "Stale" }] });
  await pending;
  expect(updates).toBe(before);
  expect(pages.sections(sections)[0]!.nodes[0]!.children).toEqual([]);
});

test("paged children inside lazy folders retain both initial and appended children", async () => {
  const sections: TreeViewSection[] = [
    { id: "history", nodes: [{ id: "folder", label: "Folder", collapsible: true }] },
  ];
  const children = {
    folder: [
      {
        id: "group",
        label: "Sessions",
        children: [{ id: "first", label: "First" }],
        nextPage: async () => ({ nodes: [{ id: "second", label: "Second" }] }),
      },
    ],
  };
  const pages = createTreePages(new AbortController().signal, () => {});
  const read = () => pages.sections(sections, children)[0]!.nodes[0]!.children![0]!;
  expect(read().children!.map((node) => node.id)).toEqual(["first"]);
  await read().pagination!.loadMore();
  expect(read().children!.map((node) => node.id)).toEqual(["first", "second"]);
  expect(read().pagination).toBeUndefined();
});

test("an authoritative empty lazy read clears previous children", () => {
  const sections = [
    { id: "history", nodes: [{ id: "folder", label: "Folder", children: [{ id: "old", label: "Old" }] }] },
  ];
  const pages = createTreePages(new AbortController().signal, () => {});
  expect(pages.sections(sections, { folder: [] })[0]!.nodes[0]!.children).toEqual([]);
});

test("unpaged trees retain their section and row identities", () => {
  const sections = [{ id: "history", nodes: [{ id: "folder", label: "Folder", children: [] }] }];
  const pages = createTreePages(new AbortController().signal, () => {});
  expect(pages.sections(sections)).toBe(sections);
});

test("refresh retains loaded depth and old rows until fresh cursor pages finish", async () => {
  const first = { id: "first", label: "First" };
  const sections: TreeViewSection[] = [
    { id: "history", nodes: [first], nextPage: async () => ({ nodes: [{ id: "second", label: "Old title" }] }) },
  ];
  const previous = createTreePages(new AbortController().signal, () => {});
  await previous.sections(sections)[0]!.pagination!.loadMore();
  let finish!: (page: TreeNodePage) => void;
  const current: TreeViewSection[] = [
    {
      ...sections[0]!,
      nodes: [{ id: "newest", label: "Newest" }],
      nextPage: async () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    },
  ];
  const refreshed = createTreePages(new AbortController().signal, () => {}, previous.snapshot());
  const read = () => refreshed.sections(current)[0]!;
  expect(read().nodes.map((node) => node.label)).toEqual(["First", "Old title"]);
  const pending = refreshed.revalidate();
  expect(read().nodes).toHaveLength(2);
  finish({ nodes: [first, { id: "second", label: "New title" }] });
  await pending;
  expect(read().nodes.map((node) => node.label)).toEqual(["Newest", "First", "New title"]);
  expect(read().pagination).toBeUndefined();
});
