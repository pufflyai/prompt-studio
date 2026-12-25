import { expect, test } from "bun:test";
import { buildVirtualRows } from "./tree-list-model";
import { treeMoveLayout } from "./tree-list-move-preview";
import { keepBelowHeader, treeListPreview, virtualTreePreview } from "./tree-list-preview";

const sections = [
  { id: "root", nodes: [{ id: "sessions", label: "Sessions" }] },
  { id: "examples", label: "Examples", nodes: [{ id: "scribble", label: "Scribble" }] },
  { id: "empty", label: "Empty", nodes: [] },
];

test("a section with children dropped immediately before its neighbor stays still", () => {
  expect(
    treeListPreview(sections, {
      id: "section:examples",
      height: 64,
      target: { kind: "section", id: "empty", edge: "before" },
    }),
  ).toBeNull();
});

test("a row moving into another tree makes space before the destination", () => {
  const drag = { id: "search", height: 32, target: { kind: "node", id: "scribble", edge: "before" } } as const;
  const preview = treeListPreview(sections, drag)!;
  expect(preview.groupId).toBe("examples");
  expect(preview.groupInsets).toEqual({ top: 0, bottom: -32 });
  expect(preview.offset("sessions")).toBe(0);
  expect(preview.offset("scribble")).toBe(32);
  expect(preview.offset("section:empty")).toBe(32);
});

test("moving behind a section shifts the entire group and leaves the next section in place", () => {
  const preview = treeListPreview(sections, {
    id: "sessions",
    height: 28,
    target: { kind: "section", id: "examples", edge: "after" },
  })!;
  expect(preview.groupId).toBeUndefined();
  expect(preview.offset("section:examples")).toBe(-28);
  expect(preview.offset("scribble")).toBe(-28);
  expect(preview.offset("section:empty")).toBe(0);
});

test("expanded branches move together and fold only while lifted in a virtual list", () => {
  const groups = [
    {
      id: "root",
      nodes: [
        { id: "a", label: "Folder", children: [{ id: "child", label: "Child" }] },
        { id: "b", label: "B" },
        { id: "c", label: "C" },
      ],
    },
  ];
  const rows = buildVirtualRows(groups, [], ["a"]);
  const preview = treeListPreview(groups, { id: "c", height: 32, target: { kind: "node", id: "a", edge: "before" } })!;
  expect(preview.offset("a")).toBe(32);
  expect(virtualTreePreview(rows, "c", preview).offsets.get("root:child")).toBe(32);
  expect(virtualTreePreview(rows, "a").rows.map((row) => row.key)).toEqual(["root:a", "root:b", "root:c"]);
  expect(virtualTreePreview(rows).rows).toHaveLength(4);
});

test("dragging a child with its selected ancestor keeps the source mounted through cancellation", () => {
  const tree = {
    sections: [
      {
        id: "root",
        nodes: [
          {
            id: "folder",
            label: "Folder",
            children: [
              { id: "child", label: "Child" },
              { id: "sibling", label: "Sibling" },
            ],
          },
          { id: "end", label: "End" },
        ],
      },
    ],
    moveSelection: true,
    activeNodeId: ["folder", "child"],
    expandedNodeIds: ["folder", "child"],
  };
  const layout = treeMoveLayout(tree, { id: "child", height: 32 }, { id: "end", position: "after" });
  expect(layout.expandedNodeIds).toEqual(["folder"]);
  expect(layout.offsets.get("sibling")).toBe(32);
  expect(layout.offsets.get("end")).toBe(-96);
  expect(treeMoveLayout(tree).expandedNodeIds).toEqual(["folder", "child"]);
});

test("native moves across sections move section headers with their rows", () => {
  const tree = { sections, expandedSectionIds: ["root", "examples"] };
  const layout = treeMoveLayout(tree, { id: "sessions", height: 32 }, { id: "scribble", position: "after" });
  expect(layout.offsets.get("scribble")).toBe(-32);
  expect(layout.offsets.get("header:examples")).toBe(-32);
});

test("a group highlight follows its displaced header when dragging down from above", () => {
  const preview = treeListPreview(sections, {
    id: "sessions",
    height: 28,
    target: { kind: "node", id: "scribble", edge: "after" },
  })!;
  expect(preview.groupInsets).toEqual({ top: -28, bottom: 0 });
});

test("fixed history rows accept drops without opening a reorder gap or hiding the source", () => {
  const source = { id: "session", height: 32 };
  const tree = {
    sections: [
      {
        id: "pinned",
        nodes: [{ id: "pin", label: "Pinned session", canDrop: true, canReorder: false, reorderPreview: true }],
      },
      {
        id: "history",
        nodes: [
          { id: source.id, label: "Session", canDrag: true, canReorder: false },
          { id: "yesterday", label: "Yesterday", canDrop: true, canReorder: false, disabled: true },
          { id: "older", label: "Older session", canDrop: true, canReorder: false },
        ],
      },
    ],
  };
  for (const id of ["yesterday", "older", source.id]) {
    expect(treeMoveLayout(tree, source, { id, position: "after" }).offsets.size).toBe(0);
  }
  expect(treeMoveLayout(tree, source, { id: "pin", position: "before" }).offsets.get("pin")).toBe(32);
});

test("dropping a row back in its original slot leaves the tree still", () => {
  const tree = {
    sections: [
      {
        id: "files",
        nodes: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
      },
    ],
  };
  expect(treeMoveLayout(tree, { id: "a", height: 24 }, { id: "b", position: "before" }).offsets.size).toBe(0);
});

test("outdenting before the next sibling keeps a target even when the visible order stays put", () => {
  const tree = {
    expandedNodeIds: ["folder"],
    sections: [
      {
        id: "files",
        nodes: [
          { id: "folder", label: "Folder", children: [{ id: "child", label: "Child" }] },
          { id: "next", label: "Next" },
        ],
      },
    ],
  };
  expect(
    treeMoveLayout(tree, { id: "child", height: 24 }, { id: "next", position: "before" }).offsets.get("next"),
  ).toBe(0);
});

test("the last row leaving a labeled group still previews at the same numeric slot", () => {
  const target = { kind: "section", id: "examples", edge: "after" } as const;
  expect(treeListPreview(sections, { id: "scribble", height: 32, target })).not.toBeNull();
  expect(treeListPreview(sections, { id: "scribble", height: 32, target: { ...target, edge: "inside" } })).toBeNull();
});

test("a row dragged up into a pinned header pushes the main rows down with it", () => {
  const node = (id: string) => ({ id, label: id });
  const all = [
    { id: "pinned", nodes: [node("home")] },
    { id: "main", nodes: [node("reports"), node("chats"), node("files")] },
  ];
  const target = { kind: "node", id: "home", edge: "before" } as const;
  const preview = treeListPreview(all, { id: "chats", height: 28, target })!;
  expect(["home", "reports", "files"].map(preview.offset)).toEqual([28, 28, 0]);
});

test("an empty group's message moves with its group", () => {
  const groups = sections.map((section) => ({ ...section, emptyState: "Nothing here" }));
  const drag = { id: "section:examples", height: 72, target: { kind: "section", id: "empty", edge: "after" } } as const;
  const preview = treeListPreview(groups, drag)!;
  const { offsets } = virtualTreePreview(buildVirtualRows(groups, ["examples", "empty"], []), drag.id, preview);
  expect(preview.offset("section:empty")).toBe(-72);
  expect([...offsets]).toContainEqual([expect.stringContaining("empty"), -72]);
});

test("a row leaving the pinned header does not pull the rows below under its edge", () => {
  const drag = { id: "sessions", height: 28, target: { kind: "node", id: "scribble", edge: "after" } } as const;
  const preview = keepBelowHeader(sections.slice(1), treeListPreview(sections, drag))!;
  expect(preview.offset("scribble")).toBe(0);
  expect(preview.offset("section:empty")).toBe(28);
});
