import { Box } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createWorkbench, getWorkbenchRenderers, type TreeAction } from "../../../model";
import { WorkbenchTreeView } from "../../../renderers/tree/tree-view";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";

const createFixture = () => {
  const workbench = createWorkbench();
  const renderers = getWorkbenchRenderers(workbench);
  const items = [
    { id: "readme", parent: "files", name: "README.md", kind: "file" },
    { id: "drafts", parent: "notes", name: "Drafts", kind: "folder" },
    { id: "checklist", parent: "drafts", name: "Launch checklist", kind: "note" },
  ];
  let nextId = 0;
  const nameInput = (kind: string) => ({
    name: {
      type: "text" as const,
      label: { folder: "Folder name", note: "Title", file: "File name" }[kind],
      required: true,
    },
  });
  const create = (kind: string, parent: string): TreeAction => ({
    id: `new-${kind}`,
    label: `New ${kind}`,
    icon: kind === "folder" ? "folder-plus" : "file-plus-2",
    params: nameInput(kind),
    inlineInput: { field: "name", placement: "child", nodeId: parent },
    run: (args) => {
      const { name } = args as { name: string };
      if (items.some((item) => item.parent === parent && item.name === name))
        throw new Error("That name is already in use.");
      items.push({ id: String(nextId++), name, kind, parent });
      renderers.refresh("inline-editing");
    },
  });
  const rename = (item: (typeof items)[number]): TreeAction => ({
    id: "rename",
    label: "Rename",
    icon: "pencil",
    args: { name: item.name },
    params: nameInput(item.kind),
    inlineInput: { field: "name", placement: "replace", nodeId: item.id },
    run: (args) => {
      const { name } = args as { name: string };
      if (items.some((other) => other.id !== item.id && other.parent === item.parent && other.name === name))
        throw new Error("That name is already in use.");
      item.name = name;
      renderers.refresh("inline-editing");
    },
  });
  renderers.registerTreeRenderer({
    id: "inline-editing",
    title: "Navigation",
    getBody: () =>
      ["files", "notes"].map((id) => ({
        id,
        collapsible: false,
        nodes: [
          {
            id,
            label: id === "files" ? "Files" : "Notes",
            icon: id === "files" ? "folder" : "notebook-pen",
            collapsible: true,
            actions: [create(id === "files" ? "file" : "note", id), create("folder", id)],
            children: items
              .filter((item) => item.parent === id)
              .map((item) => ({
                id: item.id,
                label: item.name,
                icon: item.kind === "folder" ? "folder" : "file-text",
                actions: item.kind === "folder" ? [create("note", item.id)] : [],
                contextMenuActions: [rename(item)],
                children: items
                  .filter((child) => child.parent === item.id)
                  .map((child) => ({
                    id: child.id,
                    label: child.name,
                    icon: "file-text",
                    contextMenuActions: [rename(child)],
                  })),
              })),
          },
        ],
      })),
    getChildren: () => [],
  });
  return workbench;
};

export default {
  title: "Proposals/PS-1492 Inline tree editing",
  description:
    "Use the Files or Notes row actions to add an item. Right-click a child row to rename it. Enter saves and Escape cancels.",
} satisfies CanvasMeta;

export const InlineEditing = () => {
  const [workbench] = useState(createFixture);
  return (
    <WorkbenchThemeProvider>
      <Box w="xs" h="sm">
        <WorkbenchTreeView workbench={workbench} treeViewId="inline-editing" />
      </Box>
    </WorkbenchThemeProvider>
  );
};
