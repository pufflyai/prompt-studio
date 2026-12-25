import {
  EmptyState,
  type ResourceContextAction,
  TreeList,
  type TreeListMovePolicy,
  type TreeListSection,
} from "@pstdio/ui";
import { type ReactNode, type RefObject, useDeferredValue } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { useTreeScrollRestoration } from "./tree-presentation-state";
import { TreeViewSkeleton } from "./tree-view-skeleton";

interface TreeViewBodyProps {
  error?: string | null;
  loading: boolean;
  loadingContent?: ReactNode;
  moduleLoading?: boolean;
  sections: TreeListSection[];
  backgroundContextActions?: ResourceContextAction[];
  draggable?: boolean;
  customizationAvailable?: boolean;
  activeNodeId: string | string[] | undefined;
  expandedNodeIds: string[];
  expandedSectionIds: string[];
  restore: { key: string; query: string | undefined; top: number };
  scrollRef: RefObject<HTMLDivElement | null>;
  onToggleSection: (sectionId: string) => void;
  onToggleNode: (nodeId: string) => void;
  onReorderSections?: (nextSectionIds: string[]) => void;
  onReorderNodes?: (sectionId: string, nextNodeIds: string[]) => void;
  canMove?: TreeListMovePolicy;
  onMoveNode?: (sourceNodeId: string, targetNodeId?: string, position?: "before" | "after" | "inside") => void;
  onNavigate: (event: Parameters<NonNullable<Parameters<typeof TreeList>[0]["onNavigate"]>>[0]) => void;
}

// A change of navigation level can replace every virtual row, drag target and tooltip.
// Commit the main view and its keyboard focus first. Keep search and pinned controls live.
export const TreeViewBody = ({ deferRows, ...props }: TreeViewBodyProps & { deferRows?: boolean }) => {
  const rows = <TreeRows {...props} />;
  const deferred = useDeferredValue(deferRows ? rows : null);
  // Back to project removes the return control immediately. Its first frame
  // must already contain the project rows, even if a nested render is pending.
  return deferRows && deferred ? deferred : rows;
};

const TreeRows = (props: TreeViewBodyProps) => {
  // Restore after the new list has committed, so the former viewport cannot clamp the offset.
  const { restore } = props;
  useTreeScrollRestoration(
    props.scrollRef,
    restore.key,
    restore.query,
    restore.top,
    props.loading || Boolean(props.moduleLoading),
  );
  const { t: translate } = useWorkbenchTranslation();
  const {
    error,
    loading,
    moduleLoading,
    sections,
    backgroundContextActions,
    draggable,
    customizationAvailable,
    activeNodeId,
    expandedNodeIds,
    expandedSectionIds,
    scrollRef,
    onToggleSection,
    onToggleNode,
    onReorderSections,
    onReorderNodes,
    canMove,
    onMoveNode,
    onNavigate,
  } = props;

  if (loading && sections.length === 0) return props.loadingContent ?? <TreeViewSkeleton />;
  if (error && sections.length === 0) return <TreeList sections={[]} />;
  if (moduleLoading) return <TreeList sections={[]} leadingContent={<TreeViewSkeleton />} />;

  // Keep an empty-but-customizable tree right-clickable so a fully-hidden tree
  // can still be restored from the back-of-tree menu.
  if (sections.length === 0 && (backgroundContextActions?.length ?? 0) === 0 && !customizationAvailable) {
    return <EmptyState minH="12rem" title={translate("noTreeItems")} />;
  }

  return (
    <TreeList
      sections={sections}
      backgroundContextActions={backgroundContextActions}
      draggable={draggable}
      expandedNodeIds={expandedNodeIds}
      expandedSectionIds={expandedSectionIds}
      activeNodeId={activeNodeId}
      rowVariant="compact"
      sectionGap="md"
      nodeGap="1px"
      // Late children and inline editors must not switch renderers and remount open menus.
      virtualize
      scrollRef={scrollRef}
      onToggleSection={onToggleSection}
      onToggleNode={onToggleNode}
      onReorderSections={onReorderSections}
      onReorderNodes={onReorderNodes}
      canMove={canMove}
      onMoveNode={onMoveNode}
      onNavigate={onNavigate}
    />
  );
};
