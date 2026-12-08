import { Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { TreeList } from "@pstdio/ui";
import { createWorkbench, getWorkbenchRenderers } from "pstdio-dashboard/workbench-source/model/index.ts";
import { useTreeSelection } from "pstdio-dashboard/workbench-source/renderers/tree/use-tree-selection.ts";
import { useWorkbenchStore } from "pstdio-dashboard/workbench-source/shell/shared/use-workbench-store.ts";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { useState } from "react";

const RevealNewNote = () => {
  const [workbench] = useState(() => {
    const instance = createWorkbench();
    getWorkbenchRenderers(instance).registerTreeRenderer({
      id: "notes",
      title: "Notes",
      getBody: () => [],
      getChildren: () => [],
    });
    return instance;
  });
  const [created, setCreated] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const trees = getWorkbenchRenderers(workbench);
  const state = useWorkbenchStore(trees.treeStore, (snapshot) => snapshot.statesByTreeId.notes);
  const sections = [
    {
      id: "navigation",
      nodes: [
        {
          id: "notes",
          label: "Notes",
          children: [{ id: "ideas", label: "Ideas", children: created ? [{ id: "new-note", label: "New note" }] : [] }],
        },
      ],
    },
  ];
  const activeNodeId = useTreeSelection(workbench, "notes", {
    sections,
    childrenByNodeId: {},
    activeNodeId: created ? "new-note" : undefined,
  });
  return (
    <Stack maxW="20rem" key={refresh}>
      <Button onClick={() => setCreated(true)}>New note in Ideas</Button>
      <Button onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
      <TreeList
        sections={sections}
        expandedNodeIds={state?.expandedNodeIds}
        expandedSectionIds={state?.expandedSectionIds}
        activeNodeId={activeNodeId}
        onToggleNode={(id) => trees.setNodeExpanded("notes", id, !state?.expandedNodeIds.includes(id))}
      />
    </Stack>
  );
};
const RefreshSelectedNote = (props: { resourceFree?: boolean; aliases?: boolean }) => {
  const { resourceFree, aliases } = props;
  const [workbench] = useState(() => {
    const instance = createWorkbench();
    getWorkbenchRenderers(instance).registerTreeRenderer({
      id: "notes",
      title: "Notes",
      getBody: () => [],
      getChildren: () => [],
    });
    return instance;
  });
  const [loaded, setLoaded] = useState(true);
  const [selected, setSelected] = useState("first");
  const [selectedNodeId, setSelectedNodeId] = useState("first");
  const trees = getWorkbenchRenderers(workbench);
  const state = useWorkbenchStore(trees.treeStore, (snapshot) => snapshot.statesByTreeId.notes);
  const page = { kind: "page", extensionId: "author.notes", id: "notes" } as const;
  const resource = (id: string) => ({ type: "note", id: aliases ? "shared" : id, extensionId: "author.notes" });
  const sections = [
    {
      id: "navigation",
      nodes: [
        {
          id: "notes",
          label: "Notes",
          collapsible: true,
          target: { kind: "page" as const, page },
          children: loaded
            ? ["first", "second"].map((id) => ({
                id,
                label: id,
                ...(resourceFree
                  ? { target: { kind: "page" as const, page: { ...page, id } } }
                  : { resource: resource(id) }),
              }))
            : [],
        },
      ],
    },
  ];
  const activeNodeId = useTreeSelection(workbench, "notes", {
    sections,
    childrenByNodeId: {},
    activeLocation: { page: resourceFree ? { ...page, id: selected } : page },
    activeResource: resourceFree ? undefined : resource(selected),
    selectedNodeId,
  });
  return (
    <Stack maxW="20rem">
      <Button onClick={() => setLoaded(false)}>Start refresh</Button>
      <Button onClick={() => setLoaded(true)}>Finish refresh</Button>
      <Button
        onClick={() => {
          setSelected("first");
          setSelectedNodeId("first");
        }}
      >
        Select first
      </Button>
      <Button
        onClick={() => {
          setSelected("second");
          setSelectedNodeId("second");
        }}
      >
        Select second
      </Button>
      <TreeList
        sections={sections}
        activeNodeId={activeNodeId}
        expandedNodeIds={state?.expandedNodeIds}
        expandedSectionIds={state?.expandedSectionIds}
        onToggleNode={(id) => trees.setNodeExpanded("notes", id, !state?.expandedNodeIds.includes(id))}
      />
    </Stack>
  );
};
const meta = {
  title: "Product/Workbench/Navigation/Tree/Tree selection reveal",
  component: RevealNewNote,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof RevealNewNote>;
export default meta;
export const NewNoteInCollapsedFolder: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tree-selection-reveal--new-note-in-collapsed-folder",
};
export const RefreshKeepsUserCollapse: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tree-selection-reveal--refresh-keeps-user-collapse",
  render: () => <RefreshSelectedNote />,
};
export const RefreshResourceFreePage: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tree-selection-reveal--refresh-resource-free-page",
  render: () => <RefreshSelectedNote resourceFree />,
};
export const RevisitResourceAlias: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tree-selection-reveal--revisit-resource-alias",
  render: () => <RefreshSelectedNote aliases />,
};
