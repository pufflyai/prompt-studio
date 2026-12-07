import { Button } from "@ui-sdk/react/button";
import {
  ChevronsDownUp,
  ChevronsUpDown,
  List,
  ListTree,
  PanelLeftClose,
  PanelLeftOpen,
  Rows2,
  Settings2,
  SquareSplitHorizontal,
} from "lucide-react";
import { ResourceActionMenu, type ResourceContextAction } from "@/components/overlays/resource-context-menu";
import type { ChangedFilesViewMode, DiffViewMode } from "./types";

interface DiffViewerOptionsMenuProps {
  isTreePanelOpen: boolean;
  hasFilePaths: boolean;
  viewMode: ChangedFilesViewMode;
  diffViewMode: DiffViewMode;
  isExpandAllDisabled: boolean;
  isCollapseAllDisabled: boolean;
  onToggleTreePanel: () => void;
  onViewModeChange: (viewMode: ChangedFilesViewMode) => void;
  onDiffViewModeChange: (diffViewMode: DiffViewMode) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
}

const treeGroup = { id: "tree", selectionMode: "single" } as const;
const formatGroup = { id: "format", selectionMode: "single" } as const;

export const DiffViewerOptionsMenu = (props: DiffViewerOptionsMenuProps) => {
  const {
    isTreePanelOpen,
    hasFilePaths,
    viewMode,
    diffViewMode,
    isExpandAllDisabled,
    isCollapseAllDisabled,
    onToggleTreePanel,
    onViewModeChange,
    onDiffViewModeChange,
    onExpandAll,
    onCollapseAll,
  } = props;

  const treeActions: ResourceContextAction[] = hasFilePaths
    ? [
        {
          key: "nested",
          group: treeGroup,
          icon: <ListTree size={14} />,
          label: "Nested",
          isSelected: viewMode === "nested",
          onSelect: () => onViewModeChange("nested"),
        },
        {
          key: "flat",
          group: treeGroup,
          icon: <List size={14} />,
          label: "Flat",
          isSelected: viewMode === "flat",
          onSelect: () => onViewModeChange("flat"),
        },
      ]
    : [];

  return (
    <ResourceActionMenu
      contentMinWidth="190px"
      actions={[
        {
          key: "toggle-file-tree",
          icon: isTreePanelOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />,
          label: isTreePanelOpen ? "Hide file tree" : "Show file tree",
          onSelect: onToggleTreePanel,
        },
        ...treeActions,
        {
          key: "unified",
          group: formatGroup,
          icon: <Rows2 size={14} />,
          label: "Unified",
          isSelected: diffViewMode === "unified",
          onSelect: () => onDiffViewModeChange("unified"),
        },
        {
          key: "split",
          group: formatGroup,
          icon: <SquareSplitHorizontal size={14} />,
          label: "Split",
          isSelected: diffViewMode === "split",
          onSelect: () => onDiffViewModeChange("split"),
        },
        {
          key: "expand-all",
          icon: <ChevronsUpDown size={14} />,
          label: "Expand all",
          isDisabled: isExpandAllDisabled,
          onSelect: onExpandAll,
        },
        {
          key: "collapse-all",
          icon: <ChevronsDownUp size={14} />,
          label: "Collapse all",
          isDisabled: isCollapseAllDisabled,
          onSelect: onCollapseAll,
        },
      ]}
    >
      <Button aria-label="Diff view options" data-variant="ghost" data-size="sm" data-icon-button="">
        <Settings2 size={14} aria-hidden />
      </Button>
    </ResourceActionMenu>
  );
};
