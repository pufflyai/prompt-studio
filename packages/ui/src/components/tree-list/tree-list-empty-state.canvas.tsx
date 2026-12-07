import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { GitBranch, Plus } from "lucide-react";
import { EmptyState } from "@/components/primitives/empty-state";
import { TreeList } from "./tree-list";
import type { TreeListSection } from "./tree-list.types";

const meta: CanvasMeta<typeof TreeList> = {
  title: "UI V1/Design system/Components/Data display/Tree list/Empty state",
  component: TreeList,
};
export default meta;
type Story = CanvasFrame<typeof TreeList>;
const sections: TreeListSection[] = [
  {
    id: "workspaces",
    label: "Workspaces",
    emptyState: (
      <EmptyState
        title="No workspaces"
        description="Create a workspace to start implementation."
        icon={<GitBranch size={16} />}
        size="sm"
        style={{ paddingInline: "var(--pstdio-space-sm)", paddingBlock: "var(--pstdio-space-md)", minHeight: "6rem" }}
      />
    ),
    nodes: [],
  },
];
const rowSections: TreeListSection[] = [
  {
    id: "files",
    label: "Files",
    actions: [{ id: "new-file", label: "New file", icon: <Plus size={14} /> }],
    nodes: [{ id: "files-empty", label: "No files", disabled: true, rowVariant: "empty-state" }],
  },
  {
    id: "workspaces",
    label: "Workspaces",
    actions: [{ id: "new-workspace", label: "New workspace", icon: <Plus size={14} /> }],
    nodes: [{ id: "workspaces-empty", label: "No workspaces", disabled: true, rowVariant: "empty-state" }],
  },
];
export const ExpandedSection: Story = {
  id: "components-data-display-tree-list-empty-state--expanded-section",
  render: () => (
    <div style={{ maxWidth: "20rem", borderWidth: "1px", borderStyle: "solid", padding: "var(--pstdio-space-md)" }}>
      <TreeList
        sections={sections}
        expandedSectionIds={["workspaces"]}
        rowVariant="compact"
        sectionGap="md"
        nodeGap="1px"
      />
    </div>
  ),
};
export const PlaceholderRows: Story = {
  id: "components-data-display-tree-list-empty-state--placeholder-rows",
  render: () => (
    <div style={{ maxWidth: "20rem", borderWidth: "1px", borderStyle: "solid", padding: "var(--pstdio-space-md)" }}>
      <TreeList
        sections={rowSections}
        expandedSectionIds={["files", "workspaces"]}
        rowVariant="compact"
        nodeGap="1px"
      />
    </div>
  ),
};
