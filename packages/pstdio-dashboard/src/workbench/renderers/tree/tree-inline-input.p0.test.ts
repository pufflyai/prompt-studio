import { expect, test } from "bun:test";
import type { TreeListSection } from "@pstdio/ui";
import { createWorkbench, resourceContextMenuPath } from "../../model";
import type { TreeActionParamsRequest } from "./tree-actions";
import { treeActionParamsFallback, withTreeInlineInput } from "./tree-inline-input";
import { toTreeListSection } from "./tree-list-adapter";

test.each([
  { visible: true, compatible: true, editablePreset: false },
  { visible: false, compatible: true, editablePreset: false },
  { visible: true, compatible: false, editablePreset: false },
  { visible: true, compatible: false, editablePreset: true },
])("resource tree menus preserve presets, visibility, and form requirements", async ({
  visible,
  compatible,
  editablePreset,
}) => {
  const workbench = createWorkbench();
  workbench.context.set("rename.inline", visible);
  const params = {
    title: { type: "text", required: true },
    noteId: { type: "text", resolvedFrom: "resource" },
    ...(editablePreset ? { mode: { type: "text" } as const } : {}),
  } as const;
  const preset = editablePreset ? { mode: "draft" } : undefined;
  const results: unknown[] = [];
  for (const [id, args] of [
    ["rename.default", preset],
    ["rename.alternative", { title: "Draft preset" }],
  ] as const) {
    workbench.commands.registerCommand(
      { id, label: "Rename", params: compatible || args ? params : undefined },
      { execute: (args) => void results.push(args) },
    );
    workbench.layout.registerMenuItem(resourceContextMenuPath("note"), {
      commandId: id,
      sourceCommandId: "rename",
      label: "Rename",
      args,
    });
  }
  workbench.commands.registerCommand(
    { id: "rename", label: "Rename", params },
    { execute: (args) => void results.push(args) },
  );
  let action: TreeActionParamsRequest | undefined;
  const section = toTreeListSection(
    {
      id: "notes",
      nodes: [
        {
          id: "note",
          label: "Original",
          resource: { type: "note", id: "resource-note" },
          contextMenuActions: [
            {
              id: "inline-rename",
              commandId: "rename",
              label: "Rename",
              when: "rename.inline",
              args: { noteId: "resource-note", ...preset },
              params: { title: params.title },
              inlineInput: { nodeId: "note", field: "title", placement: "replace" },
            },
          ],
        },
      ],
    },
    {},
    {
      workbench,
      onRequestParams: (request) => {
        action = request;
      },
    },
  );
  const entries = section.nodes[0].contextMenuItems!;
  expect(entries.map((item) => item.label)).toEqual(compatible ? ["Rename", "Rename"] : ["Rename", "Rename", "Rename"]);
  entries[compatible ? 0 : 2].onAction?.();
  if (visible) {
    const editor = withTreeInlineInput([section], action!, () => {})[0].nodes[0].inlineInput!;
    await editor.onCommit("Updated");
    expect(results).toEqual([{ noteId: "resource-note", title: "Updated", ...preset }]);
  } else {
    expect(action?.inlineInput).toBeUndefined();
  }
  entries[1].onAction?.();
  expect(action?.inlineInput).toBeUndefined();
  expect(action?.request.args).toEqual({ title: "Draft preset" });
});

test("inline tree actions keep failed edits and preserve the supplied command arguments", async () => {
  const sections: TreeListSection[] = [
    { id: "files", nodes: [{ id: "folder", label: "src", children: [{ id: "file", label: "one.ts" }] }] },
  ];
  let submitted: unknown;
  let closed = false;
  const request: TreeActionParamsRequest = {
    inlineInput: { field: "name", nodeId: "file", placement: "replace" },
    request: {
      record: { command: { id: "rename", label: "Rename", params: { name: { type: "text", required: true } } } },
      label: "Rename",
      args: { path: "src/one.ts", name: "one.ts" },
    },
    run: async (args) => {
      submitted = args;
      throw new Error("Name already exists");
    },
  };
  const result = withTreeInlineInput(sections, request, () => {
    closed = true;
  });
  const input = result[0]!.nodes[0]!.children![0]!.inlineInput!;
  expect(input.defaultValue).toBe("one.ts");
  await expect(input.onCommit("two.ts")).rejects.toThrow("Name already exists");
  expect(submitted).toEqual({ path: "src/one.ts", name: "two.ts" });
  expect(closed).toBe(false);
  input.onCancel?.();
  expect(closed).toBe(true);
  expect(sections[0]!.nodes[0]!.children![0]!.inlineInput).toBeUndefined();
});

test("inline creation inserts into the chosen folder or at the tree root and closes only after saving", async () => {
  const sections: TreeListSection[] = [{ id: "files", nodes: [{ id: "folder", label: "src" }] }];
  let closed = false;
  const request: TreeActionParamsRequest = {
    inlineInput: { field: "name", nodeId: "folder", placement: "child" },
    request: {
      record: { command: { id: "new", label: "New file", params: { name: { type: "text", required: true } } } },
      label: "New file",
    },
    run: async () => {},
  };
  const folder = withTreeInlineInput(sections, request, () => {
    closed = true;
  })[0]!.nodes[0]!;
  await expect(folder.children![0]!.inlineInput!.onCommit(" ")).rejects.toThrow("required");
  expect(closed).toBe(false);
  await folder.children![0]!.inlineInput!.onCommit("new.ts");
  expect(closed).toBe(true);
  request.inlineInput!.nodeId = undefined;
  expect(withTreeInlineInput(sections, request, () => {})[0]!.nodes[0]!.inlineInput).toBeDefined();
});

test.each(["header", "footer"])("inline actions keep their originating %s section", (id) => {
  const request: TreeActionParamsRequest = {
    sectionId: id,
    inlineInput: { field: "name", placement: "child" },
    request: { record: { command: { id: "new", label: "New", params: { name: { type: "text" } } } }, label: "New" },
    run: async () => {},
  };
  const body = [{ id: "body", nodes: [] }];
  expect(withTreeInlineInput(body, request, () => {})).toEqual(body);
  expect(withTreeInlineInput([{ id, nodes: [] }], request, () => {})[0].nodes[0].inlineInput).toBeDefined();
});

test("pending inline rows cannot alias provider IDs", () => {
  const request: TreeActionParamsRequest = {
    inlineInput: { field: "name", placement: "child" },
    request: { record: { command: { id: "new", label: "New", params: { name: { type: "text" } } } }, label: "New" },
    run: async () => {},
  };
  const sections = [
    {
      id: "files",
      nodes: [
        {
          id: "workbench:inline-input",
          label: "Existing",
          children: [{ id: "workbench:inline-input:1", label: "Nested" }],
        },
      ],
    },
  ];
  const result = withTreeInlineInput(sections, request, () => {});
  expect(["workbench:inline-input", "workbench:inline-input:1"]).not.toContain(result[0].nodes[0].id);
  expect(result[0].nodes[0].inlineInput).toBeDefined();
  expect(result[0].nodes[1].id).toBe("workbench:inline-input");

  const pendingId = result[0].nodes[0].id;
  expect(withTreeInlineInput(sections, request, () => {})[0].nodes[0].id).toBe(pendingId);
  expect(withTreeInlineInput(sections, { ...request }, () => {})[0].nodes[0].id).not.toBe(pendingId);
});

test("tree actions retain their parameter dialog when an inline editor cannot be placed", () => {
  const sections: TreeListSection[] = [
    {
      id: "files",
      nodes: [
        { id: "file", label: "one.ts" },
        {
          id: "provider",
          label: "Provider input",
          inlineInput: { ariaLabel: "Provider input", onCommit: async () => {} },
        },
      ],
    },
  ];
  const request: TreeActionParamsRequest = {
    inlineInput: { field: "name", nodeId: "file", placement: "replace" },
    request: {
      record: { command: { id: "rename", label: "Rename", params: { name: { type: "text" } } } },
      label: "Rename",
    },
    run: async () => {},
  };
  const fallback = () =>
    treeActionParamsFallback(
      withTreeInlineInput(sections, request, () => {}),
      request,
    );
  expect(fallback()).toBeNull();
  const nextRequest = { ...request };
  expect(
    treeActionParamsFallback(
      withTreeInlineInput(sections, request, () => {}),
      nextRequest,
    ),
  ).toBe(nextRequest);
  const inlineInput = request.inlineInput;
  request.inlineInput = undefined;
  expect(fallback()).toBe(request);
  request.inlineInput = inlineInput;
  request.inlineInput!.nodeId = "unloaded";
  expect(fallback()).toBe(request);
  request.inlineInput!.nodeId = "file";
  request.inlineInput!.field = "missing";
  expect(fallback()).toBe(request);
  request.inlineInput!.field = "name";
  request.request.record.command.params!.name = { type: "number" };
  expect(fallback()).toBe(request);
});

test("collapsed tree sections and ancestors keep the parameter dialog available", () => {
  const request: TreeActionParamsRequest = {
    inlineInput: { field: "name", nodeId: "file", placement: "replace" },
    request: {
      record: { command: { id: "rename", label: "Rename", params: { name: { type: "text" } } } },
      label: "Rename",
    },
    run: async () => {},
  };
  const sections = withTreeInlineInput(
    [
      {
        id: "files",
        label: "Files",
        nodes: [{ id: "folder", label: "src", children: [{ id: "file", label: "one.ts" }] }],
      },
    ],
    request,
    () => {},
  );
  expect(treeActionParamsFallback(sections, request, { expandedSectionIds: [], expandedNodeIds: ["folder"] })).toBe(
    request,
  );
  expect(treeActionParamsFallback(sections, request, { expandedSectionIds: ["files"], expandedNodeIds: [] })).toBe(
    request,
  );
  expect(
    treeActionParamsFallback(sections, request, { expandedSectionIds: ["files"], expandedNodeIds: ["folder"] }),
  ).toBeNull();
});
