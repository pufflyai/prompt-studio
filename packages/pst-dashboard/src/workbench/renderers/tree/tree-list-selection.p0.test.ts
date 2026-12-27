import { expect, test } from "bun:test";
import type { NavigationTarget, TreeViewSection } from "../../model";
import { resolveTreeListSelection } from "./tree-list-adapter";

test("Files selects only the active document within its workspace, and none before opening a file", () => {
  const page = { kind: "page", extensionId: "pstdio.workspaces", id: "files" } as const;
  const resource = { type: "workspace", id: "workspace" };
  const sections = [
    {
      id: "files",
      nodes: ["a.md", "b.md"].map((path) => ({
        id: path,
        label: path,
        target: { kind: "page" as const, page, resource: { ...resource, metadata: { workspaceFilePath: path } } },
      })),
    },
  ];
  const input = {
    sections,
    childrenByNodeId: {},
    activeLocation: { page, resource },
    activeResource: resource,
    resourceReferenceKey: (value: { id: string; metadata?: Record<string, unknown> }) =>
      JSON.stringify([value.id, value.metadata?.workspaceFilePath]),
  };
  expect(resolveTreeListSelection(input)).toBeUndefined();
  expect(
    resolveTreeListSelection({
      ...input,
      activeResource: { ...resource, metadata: { workspaceFilePath: "b.md" } },
      activeLocation: { page, resource: { ...resource, metadata: { workspaceFilePath: "b.md" } } },
    }),
  ).toBe("b.md");
});

test("preserves declared selection in a tree without navigation targets", () => {
  expect(
    resolveTreeListSelection({
      sections: [{ id: "guide", nodes: [{ id: "start", label: "Getting started", selected: true }] }],
      childrenByNodeId: {},
      activeLocation: { page: { kind: "page", extensionId: "author.guide", id: "guide" } },
    }),
  ).toBe("start");
});

test("preserves declared selection on rows that run commands inside a page", () => {
  const select = (id: string) => ({ kind: "command" as const, commandId: "drawing.select", args: { id } });
  const page = { kind: "page", extensionId: "author.drawing", id: "drawing" } as const;
  const resource = { type: "drawing", id: "sketch" };
  const input = {
    sections: [
      {
        id: "layers",
        nodes: [
          { id: "title", label: "Title", target: select("title") },
          { id: "card", label: "Card", target: select("card"), selected: true },
        ],
      },
    ],
    childrenByNodeId: {},
    activeLocation: { page, resource },
    activeResource: resource,
  };
  // The drawing can select a layer after the person last clicked another row.
  expect(resolveTreeListSelection({ ...input, selectedNodeId: "title" })).toBe("card");
});

test("page-slot rows follow the active tab when they share a page", () => {
  const page = { kind: "page", extensionId: "author.radar", id: "radar" } as const;
  const sections: TreeViewSection[] = [
    {
      id: "pages",
      nodes: ["overview", "threads", "settings"].map((id) => ({
        id,
        label: id,
        target: {
          kind: "compound",
          targets: [
            { kind: "page", page },
            {
              kind: "panel",
              panel: { kind: "page-slot", page, id },
              resource: id === "settings" ? { type: "section", id: "research" } : undefined,
            },
          ],
        },
      })),
    },
  ];
  const input = { sections, childrenByNodeId: {}, activeLocation: { page } };
  expect(resolveTreeListSelection({ ...input, activeSlot: { page, id: "overview" }, selectedNodeId: "threads" })).toBe(
    "overview",
  );
  expect(resolveTreeListSelection({ ...input, activeSlot: { page, id: "threads" }, selectedNodeId: "overview" })).toBe(
    "threads",
  );
  expect(
    resolveTreeListSelection({
      ...input,
      activeSlot: { page, id: "settings" },
      activeResource: { type: "section", id: "voice" },
    }),
  ).toBe("settings");
  expect(resolveTreeListSelection(input)).toBeUndefined();
});

const notesPage = { kind: "page", extensionId: "author.notes", id: "notes" } as const;
const noteResource = (id: string) => ({ type: "note", id, extensionId: "author.notes", projectId: "project" });
const notePanel = (id: string) => ({
  kind: "panel" as const,
  panel: { kind: "page-slot" as const, page: notesPage, id: "note" },
  resource: noteResource(id),
});

for (const kind of ["panel", "compound"] as const) {
  const sections: TreeViewSection[] = [
    {
      id: "notes",
      nodes: ["first", "second", "third"].map((id) => ({
        id,
        label: id,
        target: (kind === "panel"
          ? notePanel(id)
          : {
              kind: "compound",
              targets: [{ kind: "page", page: notesPage }, notePanel(id)],
            }) satisfies NavigationTarget,
      })),
    },
  ];

  test(`${kind} navigation keeps the active note selected when its page entry is clicked`, () => {
    expect(
      resolveTreeListSelection({
        sections: [
          {
            id: "navigation",
            nodes: [{ id: "notes-page", label: "Notes", target: { kind: "page", page: notesPage } }],
          },
          ...sections,
        ],
        childrenByNodeId: {},
        activeLocation: { page: notesPage },
        activeResource: noteResource("first"),
        selectedNodeId: "notes-page",
      }),
    ).toBe("first");
  });

  test.each(["first", "second"])(`${kind} navigation selects the active note after a tab switch: %s`, (id) => {
    expect(
      resolveTreeListSelection({
        sections,
        childrenByNodeId: {},
        activeLocation: { page: notesPage },
        activeResource: noteResource(id),
        selectedNodeId: id === "first" ? "second" : "first",
      }),
    ).toBe(id);
  });

  test(`${kind} navigation selects the remaining note after deleting the selected note`, () => {
    expect(
      resolveTreeListSelection({
        sections: [{ ...sections[0]!, nodes: sections[0]!.nodes.slice(1) }],
        childrenByNodeId: {},
        activeLocation: { page: notesPage },
        activeResource: noteResource("second"),
        selectedNodeId: "first",
      }),
    ).toBe("second");
  });

  test(`${kind} navigation clears the note selection when the last note tab closes`, () => {
    expect(
      resolveTreeListSelection({
        sections,
        childrenByNodeId: {},
        activeLocation: { page: notesPage },
        selectedNodeId: "first",
      }),
    ).toBeUndefined();
  });
}
