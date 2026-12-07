import { Button, Kbd, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Check, Copy, EllipsisVertical, FileText, Folder, Plus, Search, Settings, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";
import { TreeList } from "./tree-list";
import type { TreeListNavigateEvent, TreeListNode, TreeListSection } from "./tree-list.types";
import { TreeListInlineCreationStory } from "./tree-list-inline-creation-story";
import { applyTreeListOrder } from "./tree-list-order-filter";
import { useTreeListVisibilityStore, type VisibilityOverride } from "./tree-list-visibility.store";
import { buildTreeVisibilityMenuActions, filterVisibleSections } from "./tree-list-visibility-filter";

const meta: CanvasMeta<typeof TreeList> = {
  title: "UI V1/Design system/Components/Data display/Tree list/Overview",
  component: TreeList,
};
export default {
  title: "UI V1/Design system/Components/Data display/Tree list/Overview",
  fullscreen: true,
};
type Story = CanvasFrame<typeof TreeList>;
const toggleId = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]);
const actionMenuItems = Array.from({ length: 10 }, (_, index) => ({
  id: `action-${index + 1}`,
  label: `Action ${index + 1}`,
  description: `Run action ${index + 1}`,
}));
const navigationSections: TreeListSection[] = [
  {
    id: "docs",
    label: "Documentation",
    actions: [{ id: "add-doc", label: "Add document", icon: <Plus size={14} /> }],
    nodes: [
      {
        id: "overview",
        label: "Overview",
        icon: <FileText size={14} />,
        isNavigable: true,
        navigationIntent: { id: "open", payload: "overview" },
      },
      {
        id: "guides",
        label: "Guides",
        icon: <Folder size={14} />,
        children: [
          {
            id: "projects",
            label: "Projects",
            icon: <Folder size={14} />,
            children: [
              {
                id: "create-project",
                label: "Create a project",
                icon: <FileText size={14} />,
                isNavigable: true,
                navigationIntent: { id: "open", payload: "create-project" },
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    nodes: [
      {
        id: "workspace",
        label: "Workspace",
        icon: <Settings size={14} />,
        isNavigable: true,
        actions: [
          { id: "more", label: "More actions", icon: <EllipsisVertical size={14} />, menuItems: actionMenuItems },
        ],
      },
    ],
  },
];
const fileSections: TreeListSection[] = [
  {
    id: "files",
    nodes: [
      {
        id: "src",
        label: "src",
        isContainer: true,
        children: [
          {
            id: "src/components",
            label: "components",
            isContainer: true,
            children: [
              {
                id: "src/components/tree-list.tsx",
                label: "tree-list.tsx",
                icon: <FileText size={14} />,
                onActivate: () => undefined,
              },
            ],
          },
          {
            id: "src/index.ts",
            label: "index.ts",
            icon: <FileText size={14} />,
            onActivate: () => undefined,
          },
        ],
      },
    ],
  },
];
const SectionedNavigationStory = () => {
  const [expandedSections, setExpandedSections] = useState(["docs", "settings"]);
  const [expandedNodes, setExpandedNodes] = useState(["guides", "projects"]);
  const [activeNodeId, setActiveNodeId] = useState("overview");
  const [lastEvent, setLastEvent] = useState("No navigation yet");
  const handleNavigate = (event: TreeListNavigateEvent) => {
    setActiveNodeId(event.nodeId);
    setLastEvent(`${event.sectionId}:${event.nodeId}`);
  };
  return (
    <div className="pstdio-stack" style={{ maxWidth: "18rem", gap: "var(--pstdio-space-xl)" }}>
      <TreeList
        sections={navigationSections}
        expandedSectionIds={expandedSections}
        expandedNodeIds={expandedNodes}
        activeNodeId={activeNodeId}
        rowVariant="compact"
        sectionGap="md"
        nodeGap="1px"
        onNavigate={handleNavigate}
        onToggleSection={(id) => setExpandedSections((current) => toggleId(current, id))}
        onToggleNode={(id) => setExpandedNodes((current) => toggleId(current, id))}
      />
      <div style={{ borderWidth: "1px", borderStyle: "solid", padding: "var(--pstdio-space-lg)" }}>
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {lastEvent}
        </Text>
      </div>
    </div>
  );
};
const FileTreeStory = () => {
  const [expandedNodes, setExpandedNodes] = useState(["src", "src/components"]);
  const [activeNodeId, setActiveNodeId] = useState("src/components/tree-list.tsx");
  const sections = fileSections.map((section) => ({
    ...section,
    nodes: section.nodes.map((node) => ({
      ...node,
      children: node.children?.map((child) => ({
        ...child,
        children: child.children?.map((file) => ({
          ...file,
          onActivate: () => setActiveNodeId(file.id ?? ""),
        })),
      })),
    })),
  })) as TreeListSection[];
  return (
    <div
      className="pstdio-stack"
      style={{ maxWidth: "20rem", borderWidth: "1px", borderStyle: "solid", padding: "var(--pstdio-space-md)" }}
    >
      <TreeList
        sections={sections}
        expandedNodeIds={expandedNodes}
        activeNodeId={activeNodeId}
        rowVariant="tree"
        onToggleNode={(id) => setExpandedNodes((current) => toggleId(current, id))}
      />
    </div>
  );
};
const shortcutSections: TreeListSection[] = [
  {
    id: "workspace",
    label: "Workspace",
    nodes: [
      {
        id: "overview",
        label: "Overview",
        icon: <FileText size={14} />,
        actions: [
          {
            id: "add",
            label: "Add",
            icon: <Plus size={14} />,
            tooltip: (
              <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)" }}>
                <p>Add</p>
                <Kbd>⌘N</Kbd>
              </div>
            ),
          },
          { id: "copy", label: "Copy", icon: <Copy size={14} /> },
        ],
        menuItems: [
          { id: "rename", label: "Rename", endContent: <Kbd>F2</Kbd> },
          { id: "delete", label: "Delete", icon: <Trash2 size={14} />, endContent: <Kbd>⌫</Kbd> },
        ],
        contextMenuItems: [
          { id: "rename-ctx", label: "Rename", endContent: <Kbd>F2</Kbd> },
          { id: "delete-ctx", label: "Delete", icon: <Trash2 size={14} />, endContent: <Kbd>⌫</Kbd> },
        ],
      },
      {
        id: "settings",
        label: "Settings",
        icon: <Settings size={14} />,
      },
    ],
  },
];
const ShortcutTreeStory = () => (
  <div
    className="pstdio-stack"
    style={{ maxWidth: "20rem", borderWidth: "1px", borderStyle: "solid", padding: "var(--pstdio-space-md)" }}
  >
    <TreeList
      sections={shortcutSections}
      expandedSectionIds={["workspace"]}
      rowVariant="compact"
      sectionGap="md"
      nodeGap="1px"
    />
    <Text textStyle="label/XS" color="fg.muted">
      Hover the Add icon for a tooltip with a Kbd hint. Click the row chevron / right-click for menus with trailing Kbd.
    </Text>
  </div>
);
const reorderSections: TreeListSection[] = [
  {
    id: "favorites",
    label: "Favorites",
    nodes: [
      { id: "inbox", label: "Inbox", icon: <FileText size={14} /> },
      { id: "drafts", label: "Drafts", icon: <FileText size={14} /> },
      { id: "archive", label: "Archive", icon: <FileText size={14} /> },
    ],
  },
  {
    id: "projects",
    label: "Projects",
    nodes: [
      { id: "alpha", label: "Alpha", icon: <Folder size={14} /> },
      { id: "beta", label: "Beta", icon: <Folder size={14} /> },
    ],
  },
];
const ReorderableStory = () => {
  const [sectionOrder, setSectionOrder] = useState<string[]>([]);
  const [nodeOrderBySection, setNodeOrderBySection] = useState<Record<string, string[]>>({});
  const sections = applyTreeListOrder(reorderSections, sectionOrder, nodeOrderBySection);
  return (
    <div className="pstdio-stack" style={{ maxWidth: "20rem", gap: "var(--pstdio-space-xl)" }}>
      <div
        className="pstdio-stack"
        style={{ borderWidth: "1px", borderStyle: "solid", padding: "var(--pstdio-space-md)" }}
      >
        <TreeList
          sections={sections}
          expandedSectionIds={["favorites", "projects"]}
          rowVariant="compact"
          sectionGap="md"
          nodeGap="1px"
          draggable
          onReorderSections={setSectionOrder}
          onReorderNodes={(sectionId, nextNodeIds) =>
            setNodeOrderBySection((current) => ({ ...current, [sectionId]: nextNodeIds }))
          }
        />
      </div>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setSectionOrder([]);
          setNodeOrderBySection({});
        }}
      >
        Reset order
      </Button>
      <Text textStyle="label/XS" color="fg.muted">
        Drag a section header or a row (move 4px to start). Nested rows stay anchored to their parent.
      </Text>
    </div>
  );
};
const visibilitySections: TreeListSection[] = [
  {
    id: "primary",
    label: "Primary",
    nodes: [
      { id: "overview", label: "Overview", icon: <FileText size={14} /> },
      { id: "activity", label: "Activity", icon: <FileText size={14} /> },
    ],
  },
  {
    id: "advanced",
    label: "Advanced",
    hiddenByDefault: true,
    nodes: [{ id: "debug", label: "Debug", icon: <Settings size={14} /> }],
  },
];
const VisibilityStory = () => {
  const [sectionOverrides, setSectionOverrides] = useState<Record<string, VisibilityOverride>>({});
  const [nodeOverrides, setNodeOverrides] = useState<Record<string, VisibilityOverride>>({});
  const sections = filterVisibleSections(visibilitySections, sectionOverrides, nodeOverrides);
  return (
    <div className="pstdio-stack" style={{ maxWidth: "20rem", gap: "var(--pstdio-space-xl)" }}>
      <div
        className="pstdio-stack"
        style={{ borderWidth: "1px", borderStyle: "solid", padding: "var(--pstdio-space-md)" }}
      >
        <TreeList
          sections={sections}
          expandedSectionIds={["primary", "advanced"]}
          rowVariant="compact"
          sectionGap="md"
          nodeGap="1px"
        />
      </div>
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setSectionOverrides((current) => ({ ...current, advanced: "shown" }))}
        >
          Show Advanced
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setNodeOverrides((current) => ({ ...current, activity: "hidden" }))}
        >
          Hide Activity
        </Button>
      </div>
      <Text textStyle="label/XS" color="fg.muted">
        The Advanced section is hiddenByDefault. Overrides toggle visibility without mutating the source tree.
      </Text>
    </div>
  );
};
const SectionedNavigation: Story = {
  id: "components-data-display-tree-list--sectioned-navigation",
  render: () => <SectionedNavigationStory />,
};
const FileTree: Story = {
  id: "components-data-display-tree-list--file-tree",
  render: () => <FileTreeStory />,
};
const InlineFileCreation: Story = {
  id: "components-data-display-tree-list--inline-file-creation",
  render: () => <TreeListInlineCreationStory />,
};
const InlineFolderCreation: Story = {
  id: "components-data-display-tree-list--inline-folder-creation",
  render: () => <TreeListInlineCreationStory type="folder" />,
};
const ActionShortcuts: Story = {
  id: "components-data-display-tree-list--action-shortcuts",
  render: () => <ShortcutTreeStory />,
};
const Reorderable: Story = {
  id: "components-data-display-tree-list--reorderable",
  render: () => <ReorderableStory />,
};
const pinnedSections: TreeListSection[] = [
  { id: "pinned", nodes: [{ id: "search", label: "Search", icon: <Search size={14} /> }] },
  {
    id: "navigation",
    nodes: [
      { id: "sessions", label: "Sessions", icon: <FileText size={14} /> },
      { id: "notes", label: "Notes", icon: <FileText size={14} /> },
    ],
  },
];
// A bare section users emptied, like a header whose rows all moved away, still takes rows back while dragging.
const EmptiedSectionStory = () => {
  const [sectionOrder, setSectionOrder] = useState<string[]>([]);
  const [nodeOrderBySection, setNodeOrderBySection] = useState<Record<string, string[]>>({});
  return (
    <div
      className="pstdio-stack"
      style={{ maxWidth: "20rem", borderWidth: "1px", borderStyle: "solid", padding: "var(--pstdio-space-md)" }}
    >
      <TreeList
        sections={applyTreeListOrder(pinnedSections, sectionOrder, nodeOrderBySection)}
        rowVariant="compact"
        sectionGap="md"
        nodeGap="1px"
        draggable
        onReorderSections={setSectionOrder}
        onReorderNodes={(sectionId, nextNodeIds) =>
          setNodeOrderBySection((current) => ({ ...current, [sectionId]: nextNodeIds }))
        }
      />
    </div>
  );
};
const EmptiedSectionAcceptsRows: Story = {
  id: "components-data-display-tree-list--emptied-section-accepts-rows",
  render: () => <EmptiedSectionStory />,
};
const Visibility: Story = {
  id: "components-data-display-tree-list--visibility",
  render: () => <VisibilityStory />,
};
const customizationHeaderNodes: TreeListNode[] = [
  { id: "search", label: "Search", icon: <Search size={14} />, canHide: true },
];
const customizationFooterNodes: TreeListNode[] = [
  { id: "help", label: "Help", icon: <Settings size={14} />, canHide: true },
];
const customizationSections: TreeListSection[] = [
  {
    id: "navigation",
    label: "Navigation",
    canHide: true,
    nodes: [
      // Leaf rows never opt in, so they stay out of the customize menu — you hide the category, not a row.
      { id: "tickets", label: "Tickets", icon: <FileText size={14} /> },
      { id: "planner", label: "Planner", icon: <Settings size={14} /> },
    ],
  },
  {
    id: "files",
    label: "Files",
    canHide: true,
    hiddenByDefault: true,
    nodes: [{ id: "readme", label: "README.md", icon: <Folder size={14} /> }],
  },
];
const customizationMenuItems = {
  headerSections: [{ id: "header", nodes: customizationHeaderNodes }],
  sections: customizationSections,
  footerSections: [{ id: "footer", nodes: customizationFooterNodes }],
};
const customizationMenuIcons = { visibleIcon: <Check size={14} />, hiddenIcon: <Check size={14} /> };
const CUSTOMIZATION_KEY = "preview/tree-customization";
const BackgroundContextMenuStory = () => {
  const sectionOverrides = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.sectionOverrides);
  const nodeOverrides = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.nodeOverrides);
  const toggleSection = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.toggleSection);
  const toggleNode = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.toggleNode);
  const reset = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.reset);
  const sections = filterVisibleSections(customizationSections, sectionOverrides, nodeOverrides);
  const backgroundContextActions = buildTreeVisibilityMenuActions(
    customizationMenuItems,
    sectionOverrides,
    nodeOverrides,
    { onToggleSection: toggleSection, onToggleNode: toggleNode, onResetAll: reset },
    customizationMenuIcons,
  );
  return (
    <div className="pstdio-stack" style={{ maxWidth: "20rem", gap: "var(--pstdio-space-xl)" }}>
      <div style={{ borderWidth: "1px", borderStyle: "solid", height: "16rem", overflow: "hidden" }}>
        <TreeList
          sections={sections}
          expandedSectionIds={["workspace-actions", "navigation"]}
          rowVariant="compact"
          sectionGap="md"
          nodeGap="1px"
          backgroundContextActions={backgroundContextActions}
        />
      </div>
      <Text textStyle="label/XS" color="fg.muted">
        Right-click the empty area below the items to open the customize menu. Toggle entries (they disappear /
        reappear), or Reset to default — the menu stays open across toggles. Only opted-in categories and header/footer
        rows are listed (e.g. "Navigation", "Search", "Help"); leaf rows are never hideable. "Files" is hiddenByDefault.
      </Text>
    </div>
  );
};
const BackgroundContextMenu: Story = {
  id: "components-data-display-tree-list--background-context-menu",
  render: () => <BackgroundContextMenuStory />,
};
// Mirrors the dashboard host (WorkbenchTreeView): TreeList inside a flex-column
// ScrollArea. Verifies the back-of-tree menu is reachable across the whole
// scroll area, not just the rows.
const BackgroundContextMenuInScrollAreaStory = () => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sectionOverrides = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.sectionOverrides);
  const nodeOverrides = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.nodeOverrides);
  const toggleSection = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.toggleSection);
  const toggleNode = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.toggleNode);
  const reset = useTreeListVisibilityStore(CUSTOMIZATION_KEY, (state) => state.reset);
  const sections = filterVisibleSections(customizationSections, sectionOverrides, nodeOverrides);
  const backgroundContextActions = buildTreeVisibilityMenuActions(
    customizationMenuItems,
    sectionOverrides,
    nodeOverrides,
    { onToggleSection: toggleSection, onToggleNode: toggleNode, onResetAll: reset },
    customizationMenuIcons,
  );
  return (
    <div
      className="pstdio-flex"
      style={{ flexDirection: "column", height: "20rem", maxWidth: "20rem", borderWidth: "1px", borderStyle: "solid" }}
    >
      <ScrollArea
        viewportRef={scrollRef}
        viewportProps={{ style: { display: "block", overflowX: "hidden" } }}
        contentProps={{
          style: { minWidth: "100%", width: "100%", minHeight: "100%", display: "flex", flexDirection: "column" },
        }}
        style={{ flex: 1, minHeight: 0, width: "100%" }}
      >
        <div style={{ width: "100%", minWidth: 0, flex: "1 0 auto", display: "flex", flexDirection: "column" }}>
          <TreeList
            sections={sections}
            expandedSectionIds={["workspace-actions", "navigation"]}
            rowVariant="compact"
            sectionGap="md"
            nodeGap="1px"
            backgroundContextActions={backgroundContextActions}
            scrollRef={scrollRef}
          />
        </div>
      </ScrollArea>
    </div>
  );
};
const BackgroundContextMenuInScrollArea: Story = {
  id: "components-data-display-tree-list--background-context-menu-in-scroll-area",
  render: () => <BackgroundContextMenuInScrollAreaStory />,
};

const Examples = createCanvasExampleNavigator(meta, {
  SectionedNavigation,
  FileTree,
  InlineFileCreation,
  InlineFolderCreation,
  ActionShortcuts,
  Reorderable,
  EmptiedSectionAcceptsRows,
  Visibility,
  BackgroundContextMenu,
  BackgroundContextMenuInScrollArea,
});
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as SectionedNavigation };
