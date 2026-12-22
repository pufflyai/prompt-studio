import { Box } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createWorkbench, type TreeNode } from "../../../../model/index";
import { WorkbenchTreeView } from "../../../../renderers/tree/tree-view";
import { WorkbenchThemeProvider } from "../../../../shell/theme/workbench-theme-provider";

const createFixture = (count: number) => {
  const workbench = createWorkbench();
  const sessions: TreeNode[] = [
    { id: "research", label: "Research", icon: "circle-check" },
    { id: "planning", label: "Plan next release", icon: "circle-check" },
    { id: "notes", label: "Draft notes", icon: "circle-check" },
  ];
  const pinned = sessions.slice(0, count);
  const row = (node: TreeNode) => ({ ...node, canDrag: true, canDrop: true });
  workbench.views.registerView({
    id: "sessions",
    title: "Sessions",
    body: {
      kind: "tree",
      getChildren: (node) => node.children ?? [],
      getBody: () => [
        {
          id: "pinned",
          label: "Pinned",
          collapsible: false,
          nodes: pinned.length
            ? pinned.map((node) => ({ ...row(node), canReorder: false, reorderPreview: true }))
            : [
                {
                  id: "pinned-sessions",
                  label: "Drop a session here",
                  icon: "pin",
                  tone: "muted",
                  canDrop: true,
                  canReorder: false,
                },
              ],
        },
        {
          id: "sessions",
          label: "Sessions",
          collapsible: false,
          nodes: sessions
            .filter((node) => !pinned.includes(node))
            .flatMap((node, index) => [
              {
                id: `day-${node.id}`,
                label: ["Today", "Yesterday", "Monday"][index]!,
                disabled: true,
                canDrop: true,
                canReorder: false,
              },
              { ...row(node), canReorder: false },
            ]),
        },
      ],
      moveNode: (source, target, { position }) => {
        const session = sessions.find((node) => node.id === source.id);
        if (!session) return;
        const previous = pinned.indexOf(session);
        if (previous !== -1) pinned.splice(previous, 1);
        const neighbour = pinned.findIndex((node) => node.id === target?.id);
        if (target?.id === "pinned-sessions") pinned.unshift(session);
        else if (neighbour !== -1) pinned.splice(neighbour + (position === "before" ? 0 : 1), 0, session);
      },
    },
  });
  return workbench;
};

const onSidenavContextActionsChange = () => {};

const SessionList = ({ count }: { count: number }) => {
  const [workbench] = useState(() => createFixture(count));
  return (
    <WorkbenchThemeProvider>
      <Box w="80" h="80">
        <WorkbenchTreeView
          workbench={workbench}
          treeViewId="sessions"
          onSidenavContextActionsChange={onSidenavContextActionsChange}
        />
      </Box>
    </WorkbenchThemeProvider>
  );
};

export const PinSessions = () => <SessionList count={0} />;
export const ReorderPinned = () => <SessionList count={2} />;
export const DragOutToUnpin = () => <SessionList count={1} />;

export default {
  title: "Product/Workbench/Navigation/Tree/Session pinning",
  description:
    "Drag a session into Pinned. Pinned rows make room for a new position. Dated history stays in order, even when you drop a pinned session there to unpin it.",
} satisfies CanvasMeta;
