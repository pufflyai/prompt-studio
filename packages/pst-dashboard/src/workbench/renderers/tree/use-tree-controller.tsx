import type { ResourceContextAction } from "@pstdio/ui";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { ResourceRef, TreeViewSection, WorkbenchCore, WorkbenchPanelInstance } from "../../model";
import { getWorkbenchRenderers } from "../../model";
import type { TreeGroupScope } from "../../model/registries/renderers/tree-renderer-types";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-params-dialog";
import { WorkbenchIcon } from "../../shell/shared/icon";
import type { SidenavContextActionsChange } from "../../shell/shared/sidenav-context-actions";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";
import { InitialResourcePending } from "../../shell/workbench/use-initial-resource";
import { useSidenavLevelTransition } from "./sidenav-level-transition";
import type { TreeActionParamsRequest } from "./tree-actions";
import { useTreeActionInput } from "./tree-inline-input";
import { toTreeListSection } from "./tree-list-adapter";
import { createTreeNavigator } from "./tree-navigator";
import { pinnedOnlyNodeIds, usePinnedTreeState } from "./tree-pinned-only";
import { useTreeViewState } from "./tree-presentation-state";
import { createToggleTreeNode, createToggleTreeSection } from "./tree-view-navigation";
import { useTreeWorkbenchContext } from "./tree-workbench-context";
import { useTreeData } from "./use-tree-data";
import { useTreeMultiSelection } from "./use-tree-multi-selection";
import { useTreeSelection } from "./use-tree-selection";
import { useTreeViewCustomization } from "./use-tree-view-customization";

export interface WorkbenchTreeViewProps {
  readOwnerKey?: string;
  visible?: boolean;
  /** Hosted in a status-bar popover, which floats above every panel. */
  statusBar?: boolean;
  loadingContent?: ReactNode;
  placement?: WorkbenchPanelInstance;
  workbench: WorkbenchCore;
  treeViewId: string;
  activeNodeId?: string | null;
  resource?: ResourceRef;
  viewId?: string;
  renderParamField?: CommandParamFieldRenderer;
  onOpenResourceError?: (error: unknown) => void;
  onSidenavContextActionsChange?: SidenavContextActionsChange;
}

const treeVisibilityIcons = {
  visibleIcon: <WorkbenchIcon name="eye" size={14} />,
  hiddenIcon: <WorkbenchIcon name="eye-off" size={14} />,
};

const treeCustomizationOptions = (
  sections: TreeViewSection[],
  isSidenav: boolean,
  groupScope: TreeGroupScope | undefined,
  openVisibility: () => void,
  hostMoves: boolean,
) => ({
  pinnedOnlyNodeIds: pinnedOnlyNodeIds(sections),
  allowGroups: isSidenav,
  groupScope,
  openVisibility,
  hostMovedNodeIds: hostMoves
    ? new Set(sections.flatMap((section) => section.nodes.filter((node) => node.canDrag).map((node) => node.id)))
    : undefined,
});

const useSidenavContextActions = (
  ownerId: string,
  actions: ResourceContextAction[],
  revision: string,
  onChange: SidenavContextActionsChange | undefined,
) => {
  const actionsRef = useRef(actions);
  // Updated after render, before the effect below reads it: React Compiler skips hooks that write
  // refs while rendering.
  useEffect(() => {
    actionsRef.current = actions;
  }, [actions]);

  useEffect(() => {
    void revision;
    onChange?.({ ownerId, actions: actionsRef.current });
  }, [ownerId, revision, onChange]);

  useEffect(
    () => () => {
      onChange?.({ ownerId, actions: [] });
    },
    [ownerId, onChange],
  );
};

// Keep adaptation independent of the current selection so compiled trees reuse their row data.
const createTreeListRegions = (
  input: Parameters<typeof createToggleTreeNode>[0],
  resource: ResourceRef | undefined,
  isSidenav: boolean,
  actionInput: ReturnType<typeof useTreeActionInput>,
  shortcutHints: boolean,
  onOpenResourceError: WorkbenchTreeViewProps["onOpenResourceError"],
) => {
  const { workbench, body, header, footer, childrenByNodeId, treeViewId, stateScope } = input;
  const toggleNode = createToggleTreeNode(input);
  const adapterContext = {
    workbench,
    resource,
    isSidenav,
    shortcutHints,
    onCommandError: onOpenResourceError,
    onRequestParams: (request: TreeActionParamsRequest) => {
      const parent = request.inlineInput?.placement === "child" ? request.inlineInput.nodeId : undefined;
      if (
        parent &&
        !getWorkbenchRenderers(workbench).getTreeState(treeViewId, stateScope).expandedNodeIds.includes(parent)
      )
        toggleNode(parent);
      actionInput.setRequest(request);
    },
  };
  const adaptSections = (sections: TreeViewSection[]) =>
    actionInput.sections(sections.map((section) => toTreeListSection(section, childrenByNodeId, adapterContext)));
  return {
    toggleNode,
    regions: {
      headerSections: adaptSections(header),
      sections: adaptSections(body),
      footerSections: adaptSections(footer),
    },
  };
};

const hasDraggableResource = (section: TreeViewSection) =>
  section.nodes.some(
    (node) =>
      node.canDrag && (node.target?.kind === "page" || node.target?.kind === "panel") && Boolean(node.target.resource),
  );

export const useTreeController = (props: WorkbenchTreeViewProps) => {
  const { workbench, treeViewId, activeNodeId, resource, viewId } = props;
  const { onOpenResourceError, onSidenavContextActionsChange } = props;
  const isSidenav = Boolean(onSidenavContextActionsChange);
  const initialResourcePending = useContext(InitialResourcePending);
  const treeRef = useRef<HTMLDivElement>(null);
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const treeRenderer = getWorkbenchRenderers(workbench).getTreeRenderer(treeViewId);
  const viewState = useTreeViewState(workbench, treeViewId, resource, props.placement, isSidenav);
  const { projectId, hostRegion, owner, stateScope, presentationKey, presentation, treeState } = viewState;
  const query = treeRenderer?.searchable ? presentation.filter.trim() || undefined : undefined;
  const { body, childrenByNodeId, moveNode, error, footer, groupScope, header, loadChildren, loading, retry } =
    useTreeData(workbench, treeViewId, {
      resource,
      viewId,
      filter: query,
      ownerKey: props.readOwnerKey,
      onMoveError: onOpenResourceError,
      placement: props.placement,
      stateScope,
      noticeTitle: props.visible === false ? undefined : treeRenderer?.title,
      // Collapsed navigation rows otherwise issue their extension commands
      // while the editor is still waiting for its first text session.
      enabled: props.visible !== false && !(initialResourcePending && isSidenav),
    });
  const actionInput = useTreeActionInput(`${treeViewId}:${projectId}:${resource?.id}`);
  const shortcutHints = useWorkbenchStore(workbench.keyboard.store, (state) => state.active || state.preview);
  const { toggleNode, regions } = createTreeListRegions(
    {
      workbench,
      treeViewId,
      stateScope,
      body,
      header,
      footer,
      childrenByNodeId,
      loadChildren,
    },
    resource,
    isSidenav,
    actionInput,
    shortcutHints,
    onOpenResourceError,
  );

  const {
    visibleHeaderSections,
    visibleSections,
    visibleFooterSections,
    backgroundContextActions,
    customizationRevision,
    visibilityItems,
    resetCustomization,
    onReorderSections,
    onReorderNodes,
    onMoveSection,
  } = useTreeViewCustomization(
    `${treeViewId}:${projectId ?? "global"}`,
    regions,
    treeVisibilityIcons,
    treeCustomizationOptions(
      [...header, ...body, ...footer],
      isSidenav,
      groupScope,
      () => setVisibilityOpen(true),
      Boolean(moveNode),
    ),
  );
  useSidenavContextActions(
    props.placement?.instanceId ?? treeViewId,
    backgroundContextActions,
    customizationRevision,
    onSidenavContextActionsChange,
  );
  const activeNodeSelection = useTreeSelection(
    workbench,
    treeViewId,
    {
      ...viewState,
      sections: [...header, ...body, ...footer],
      childrenByNodeId,
      activeNodeId,
      selectedNodeId: treeState.selectedNodeId,
    },
    stateScope,
  );

  const selection = useTreeMultiSelection({
    workbench,
    scope: JSON.stringify([treeViewId, stateScope, projectId, resource?.type, resource?.id]),
    rows: { sections: body, childrenByNodeId, expandedNodeIds: treeState.expandedNodeIds },
    sections: visibleSections,
    activeNodeId: activeNodeSelection,
    resource,
    moveNode: isSidenav ? undefined : moveNode,
    onError: onOpenResourceError,
  });

  useTreeWorkbenchContext(workbench, props.placement?.instanceId, projectId, {
    selectedId: treeState.selectedNodeId,
    sections: [...header, ...body, ...footer],
    childrenByNodeId,
  });

  const levelTransition = useSidenavLevelTransition(workbench, isSidenav, loading || Boolean(treeState.loading));

  const pinnedHeader = usePinnedTreeState(visibleHeaderSections, activeNodeSelection, treeState);
  const pinnedFooter = usePinnedTreeState(visibleFooterSections, activeNodeSelection, treeState);

  if (!treeRenderer) return null;

  const toggleSection = createToggleTreeSection(workbench, treeViewId, stateScope);

  const navigate = createTreeNavigator({
    workbench,
    treeViewId,
    stateScope,
    isSidenav,
    hostRegion,
    owner,
    onOpenResourceError,
  });
  // Resource rows that open as pages or panels can be dragged out to tabs from Navigation,
  // docked widgets and status-bar popovers.
  const tabDrag = isSidenav || ((hostRegion !== "main" || Boolean(props.statusBar)) && body.some(hasDraggableResource));
  const treeControls = {
    draggable: tabDrag,
    onToggleSection: toggleSection,
    onToggleNode: toggleNode,
    onReorderNodes,
    onMoveNode: moveNode,
    canMove: treeRenderer.canMove,
    onNavigate: navigate,
  };

  return {
    treeRenderer,
    treeRef,
    scrollRef,
    isSidenav,
    visibilityOpen,
    setVisibilityOpen,
    presentation,
    restore: { key: presentationKey, query, top: presentation.scrollTop },
    treeState,
    initial: !body.length && !header.length && !footer.length,
    error,
    retry,
    loading,
    actionInput,
    visibilityItems,
    resetCustomization,
    selection: { ...selection, onMoveNode: selection.onMoveNode ?? moveNode },
    levelTransition,
    visibleHeaderSections,
    visibleSections,
    visibleFooterSections,
    pinnedHeader,
    pinnedFooter,
    tabDrag,
    treeControls,
    backgroundContextActions,
    onMoveSection,
    onReorderSections,
    onReorderNodes,
  };
};
