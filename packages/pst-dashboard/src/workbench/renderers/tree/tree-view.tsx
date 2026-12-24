import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { InitialResourcePending } from "../../shell/workbench/use-initial-resource";
import { createTreeNavigator } from "./tree-navigator";
import { TreeViewSkeleton } from "./tree-view-skeleton";

export { createTreeNavigator } from "./tree-navigator";

import { Flex, Text } from "@chakra-ui/react";
import { type ResourceContextAction, TreeList, TreeListDragProvider } from "@pstdio/ui";
import { type ComponentProps, type ReactNode, useContext, useDeferredValue, useEffect, useRef, useState } from "react";
import type { ResourceRef, TreeViewSection, WorkbenchCore, WorkbenchPanelInstance } from "../../model";
import { getWorkbenchRenderers } from "../../model";
import type { TreeGroupScope } from "../../model/registries/renderers/tree-renderer-types";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-params-dialog";
import { WorkbenchIcon } from "../../shell/shared/icon";
import type { SidenavContextActionsChange } from "../../shell/shared/sidenav-context-actions";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";
import { workbenchBackgrounds } from "../../shell/theme/workbench-theme-background";
import { RendererReadNotice } from "../renderer-read-notice";
import { useSidenavLevelTransition } from "./sidenav-level-transition";
import type { TreeActionParamsRequest } from "./tree-actions";
import { createTreeBackgroundActions } from "./tree-background-actions";
import { useTreeActionInput } from "./tree-inline-input";
import { toTreeListSection } from "./tree-list-adapter";
import { TreeModeReturn } from "./tree-mode-return";
import { TreeParamsDialog } from "./tree-params-dialog";
import { pinnedOnlyNodeIds, usePinnedTreeState } from "./tree-pinned-only";
import { useTreeViewState } from "./tree-presentation-state";
import { createTreeTabDropHandler } from "./tree-tab-drop";
import { TreeViewBody } from "./tree-view-body";
import { createToggleTreeNode, createToggleTreeSection } from "./tree-view-navigation";
import { TreeViewSearch } from "./tree-view-search";
import { TreeViewport } from "./tree-viewport";
import { TreeVisibilityDialog } from "./tree-visibility-dialog";
import { useTreeWorkbenchContext } from "./tree-workbench-context";
import { useTreeData } from "./use-tree-data";
import { useTreeSelection } from "./use-tree-selection";
import { useTreeViewCustomization } from "./use-tree-view-customization";

interface WorkbenchTreeViewProps {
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

export const WorkbenchTreeView = (props: WorkbenchTreeViewProps) => {
  const { workbench, treeViewId, activeNodeId, resource, viewId } = props;
  const { renderParamField, onOpenResourceError, onSidenavContextActionsChange } = props;
  const isSidenav = Boolean(onSidenavContextActionsChange);
  const treeRef = useRef<HTMLDivElement>(null);
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const treeRenderer = getWorkbenchRenderers(workbench).getTreeRenderer(treeViewId);
  const viewState = useTreeViewState(workbench, treeViewId, resource, props.placement, isSidenav);
  const { projectId, hostRegion, owner, stateScope, presentationKey, presentation, treeState } = viewState;
  const query = treeRenderer?.searchable ? presentation.filter.trim() || undefined : undefined;
  const { body, childrenByNodeId, moveNode, error, footer, groupScope, header, loadChildren, loading, retry } =
    useTreeData(
      workbench,
      treeViewId,
      resource,
      viewId,
      query,
      props.readOwnerKey,
      onOpenResourceError,
      props.placement,
      stateScope,
      props.visible === false ? undefined : treeRenderer?.title,
    );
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

  useTreeWorkbenchContext(workbench, props.placement?.instanceId, projectId, {
    selectedId: treeState.selectedNodeId,
    sections: [...header, ...body, ...footer],
    childrenByNodeId,
  });

  const levelTransition = useSidenavLevelTransition(workbench, isSidenav, loading || Boolean(treeState.loading));

  const pinnedHeader = usePinnedTreeState(visibleHeaderSections, activeNodeSelection, treeState);
  const pinnedFooter = usePinnedTreeState(visibleFooterSections, activeNodeSelection, treeState);

  const initial = useContext(InitialResourcePending);
  // Render navigation as soon as any portion of the tree is usable. A
  // background refresh must never replace existing rows with a placeholder.
  const hasRows = [...header, ...body, ...footer].some((section) => section.nodes.length > 0);
  const ready = useDeferredValue(!loading || hasRows || Boolean(error), false);
  if (!treeRenderer) return <MissingTreeRenderer />;
  if (initial && isSidenav && !ready) return <TreeViewSkeleton label={treeRenderer.title} />;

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

  return (
    <TreeListDragProvider
      onDropOutside={tabDrag ? createTreeTabDropHandler(workbench) : undefined}
      sections={[...visibleHeaderSections, ...visibleSections, ...visibleFooterSections]}
      canMove={treeRenderer.canMove}
      onReorderSections={onMoveSection}
      onReorderNodes={onReorderNodes}
    >
      <Flex
        as="section"
        ref={treeRef}
        tabIndex={-1}
        direction="column"
        h="full"
        minH="0"
        minW="0"
        aria-label={treeRenderer.title}
        aria-busy={loading}
      >
        <PinnedTree
          slot="header"
          tree={{ ...treeControls, ...pinnedHeader, sections: visibleHeaderSections }}
          onReorderSections={onReorderSections}
        />
        {isSidenav ? <TreeModeReturn workbench={workbench} /> : null}
        <TreeViewSearch
          visible={Boolean(treeRenderer.searchable)}
          placeholder={treeRenderer.searchPlaceholder}
          value={presentation.filter}
          onChange={presentation.setFilter}
        />
        {error && !isSidenav ? <RendererReadNotice error={error} retry={retry} /> : null}
        <TreeViewport
          scrollRef={scrollRef}
          levelTransition={levelTransition}
          onScroll={(scrollTop) => {
            if (!loading) presentation.update({ scrollTop });
          }}
        >
          <TreeViewBody
            deferRows={levelTransition.depth > 0}
            restore={{ key: presentationKey, query, top: presentation.scrollTop }}
            {...treeControls}
            activeNodeId={activeNodeSelection}
            expandedNodeIds={treeState.expandedNodeIds}
            expandedSectionIds={treeState.expandedSectionIds}
            loadingContent={props.loadingContent}
            error={error}
            loading={loading}
            moduleLoading={treeState.loading}
            sections={visibleSections}
            backgroundContextActions={
              isSidenav ? undefined : createTreeBackgroundActions(visibleSections, backgroundContextActions)
            }
            customizationAvailable={isSidenav}
            scrollRef={scrollRef}
            onReorderSections={(nextSectionIds) => onReorderSections("content", nextSectionIds)}
          />
        </TreeViewport>
        <PinnedTree
          slot="footer"
          tree={{ ...treeControls, ...pinnedFooter, sections: visibleFooterSections }}
          onReorderSections={onReorderSections}
        />
        {visibilityOpen ? (
          <TreeVisibilityDialog
            items={visibilityItems}
            onReset={resetCustomization}
            onClose={() => setVisibilityOpen(false)}
            returnFocus={() => treeRef.current}
          />
        ) : null}
        <TreeParamsDialog
          request={actionInput.request}
          sections={[...visibleHeaderSections, ...visibleSections, ...visibleFooterSections]}
          expansion={treeState}
          renderParamField={renderParamField}
          workbench={workbench}
          onClose={actionInput.close}
        />
      </Flex>
    </TreeListDragProvider>
  );
};

const PinnedTree = (props: {
  slot: "header" | "footer";
  tree: ComponentProps<typeof TreeList>;
  onReorderSections(slot: "header" | "footer", ids: string[]): void;
}) => {
  const { slot, tree, onReorderSections } = props;
  if (!tree.sections.length) return null;
  return (
    <Flex bg={workbenchBackgrounds.sidenav} flexShrink={0}>
      <TreeList
        {...tree}
        rowVariant="compact"
        nodeGap="1px"
        sectionGap={slot === "header" ? "1px" : "md"}
        onReorderSections={(ids) => onReorderSections(slot, ids)}
      />
    </Flex>
  );
};

const MissingTreeRenderer = () => {
  const { t: translate } = useWorkbenchTranslation();
  return (
    <Text textStyle="paragraph/S/regular" color="fg.muted" p="sm">
      {translate("treeRendererMissing")}
    </Text>
  );
};
