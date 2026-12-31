import { Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { TreeList } from "@pstdio/ui";
import { useState } from "react";
import { createWorkbench, getWorkbenchRenderers } from "../../../../model/index";
import { useTreeSelection } from "../../../../renderers/tree/use-tree-selection";
import { useWorkbenchStore } from "../../../../shell/shared/use-workbench-store";
import { WorkbenchThemeProvider } from "../../../../shell/theme/workbench-theme-provider";
import { frame, variants } from "../../../example-frame";
import * as TreeMovementExamples from "./tree-movement.examples";
import * as TreeMultiSelectionExamples from "./tree-multi-selection.examples";
import * as TreeParamsDialogExamples from "./tree-params-dialog.examples";
import * as TreeResourceActionsExamples from "./tree-resource-actions.examples";
import * as TreeResourceNavigationExamples from "./tree-resource-navigation.examples";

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
  component: RevealNewNote,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof RevealNewNote>;

const NewNoteInCollapsedFolderState: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tree-selection-reveal--new-note-in-collapsed-folder",
};
const RefreshKeepsUserCollapse: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tree-selection-reveal--refresh-keeps-user-collapse",
  render: () => <RefreshSelectedNote />,
};
const RefreshResourceFreePage: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tree-selection-reveal--refresh-resource-free-page",
  render: () => <RefreshSelectedNote resourceFree />,
};
const RevisitResourceAlias: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tree-selection-reveal--revisit-resource-alias",
  render: () => <RefreshSelectedNote aliases />,
};

export default { title: "Product/Workbench/Navigation/Tree/Selection and actions" };

export const NewNoteInCollapsedFolder = {
  name: "Reveal selection",
  ...variants(meta, {
    "New note in collapsed folder": NewNoteInCollapsedFolderState,
    "Refresh keeps user collapse": RefreshKeepsUserCollapse,
    "Refresh resource free page": RefreshResourceFreePage,
    "Revisit resource alias": RevisitResourceAlias,
  }),
};

export const DeferredPersistence = {
  name: "Move a file",
  ...frame(TreeMovementExamples.default, TreeMovementExamples.DeferredPersistence),
};

export const RangeAndToggle = {
  name: "Select multiple files",
  ...frame(TreeMultiSelectionExamples.default, TreeMultiSelectionExamples.RangeAndToggle),
};

export const PendingSave = {
  name: "Rename a file",
  ...frame(TreeParamsDialogExamples.default, TreeParamsDialogExamples.PendingSave),
};

export const Sidenav = {
  name: "File actions",
  fullscreen: true,
  ...variants(TreeResourceActionsExamples.default, {
    Sidenav: TreeResourceActionsExamples.Sidenav,
    Standalone: TreeResourceActionsExamples.Standalone,
  }),
};

export const SharedNavigation = {
  name: "Open a resource",
  fullscreen: true,
  ...variants(TreeResourceNavigationExamples.default, {
    "Shared navigation": TreeResourceNavigationExamples.SharedNavigation,
    "Page resource actions": TreeResourceNavigationExamples.PageResourceActions,
    "Resource dependent mode": TreeResourceNavigationExamples.ResourceDependentMode,
  }),
};
