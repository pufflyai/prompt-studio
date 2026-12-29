import { Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createWorkbench, getWorkbenchRenderers, type TreeNode } from "../../../../model/index";
import { WorkbenchTreeView } from "../../../../renderers/tree/tree-view";
import { PaletteParamsDialog } from "../../../../shell/command-palette/palette-params-dialog";
import { WorkbenchThemeProvider } from "../../../../shell/theme/workbench-theme-provider";

const createFixture = () => {
  const workbench = createWorkbench();
  let paths = ["documentation", "documentation/guide.md", "documentation/plan.md", "src", "notes.md", "README.md"];
  const remove = (path: string) => {
    paths = paths.filter((entry) => entry !== path && !entry.startsWith(`${path}/`));
  };
  const deleteAll = async (args: unknown[]) => {
    const targets = args.map((entry) => (entry as { path: string }).path);
    await workbench.commandPalette.requestConfirmation(`Delete ${targets.length} items`, {
      description: `These items and everything in them will be permanently removed: ${targets.join(", ")}`,
      onConfirm: async () => {
        for (const path of targets) remove(path);
        getWorkbenchRenderers(workbench).refresh("files");
      },
    });
  };
  const nodes = (parent: string): TreeNode[] =>
    paths
      .filter((path) => path.split("/").slice(0, -1).join("/") === parent)
      .map((path) => {
        const directory = !path.includes(".");
        return {
          id: path,
          label: path.split("/").at(-1)!,
          rowVariant: "file",
          canDrag: true,
          canDrop: true,
          ...(directory ? { icon: "folder", collapsible: true, children: nodes(path) } : { fileName: path }),
          contextMenuActions: [
            {
              id: "delete",
              label: directory ? "Delete folder" : "Delete file",
              icon: "trash-2",
              args: { path },
              run: () => deleteAll([{ path }]),
              batchDelete: { commandId: "delete", run: deleteAll },
            },
          ],
        };
      });
  workbench.views.registerView({
    id: "files",
    title: "Files",
    body: {
      kind: "tree",
      defaultExpandedNodeIds: ["documentation"],
      getBody: () => [{ id: "files", label: "Files", collapsible: false, nodes: nodes("") }],
      getChildren: (node) => node.children ?? [],
      moveNode: (source, target, ctx) => {
        const parent = ctx.position === "inside" ? target?.id : target?.id.split("/").slice(0, -1).join("/");
        const destination = [parent, source.id.split("/").at(-1)].filter(Boolean).join("/");
        paths = paths.map((path) =>
          path === source.id || path.startsWith(`${source.id}/`) ? destination + path.slice(source.id.length) : path,
        );
        ctx.refresh();
      },
    },
  });
  return workbench;
};

const SelectSeveralFiles = () => {
  const [workbench] = useState(createFixture);
  return (
    <Stack maxW="20rem">
      <Text>Shift-click a range or Cmd/Ctrl-click rows, then right-click or drag the selection.</Text>
      <WorkbenchTreeView workbench={workbench} treeViewId="files" />
      <PaletteParamsDialog workbench={workbench} />
    </Stack>
  );
};

const meta = {
  title: "Product/Workbench/Navigation/Tree/Select several files",
  component: SelectSeveralFiles,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof SelectSeveralFiles>;
export default meta;
export const RangeAndToggle: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-tree-select-several-files--range-and-toggle",
};
