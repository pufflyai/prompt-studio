import { ViewLayout } from "@pstdio/ui";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { PinnedTree } from "./pinned-tree";
import { useTreeController, type WorkbenchTreeViewProps } from "./use-tree-controller";

export { createTreeNavigator } from "./tree-navigator";

import { Flex, Text } from "@chakra-ui/react";
import { TreeListDragProvider } from "@pstdio/ui";
import { RendererReadNotice } from "../renderer-read-notice";
import { createTreeBackgroundActions } from "./tree-background-actions";
import { TreeModeReturn } from "./tree-mode-return";
import { TreeParamsDialog } from "./tree-params-dialog";
import { createTreeTabDropHandler } from "./tree-tab-drop";
import { TreeViewBody } from "./tree-view-body";
import { TreeViewSearch } from "./tree-view-search";
import { TreeViewport } from "./tree-viewport";
import { TreeVisibilityDialog } from "./tree-visibility-dialog";

export const WorkbenchTreeView = (props: WorkbenchTreeViewProps) => {
  const controller = useTreeController(props);
  if (!controller) return <MissingTreeRenderer />;
  const { workbench, renderParamField } = props;
  const {
    treeRenderer,
    treeRef,
    scrollRef,
    isSidenav,
    visibilityOpen,
    setVisibilityOpen,
    presentation,
    restore,
    treeState,
    error,
    retry,
    loading,
    initial,
    actionInput,
    visibilityItems,
    resetCustomization,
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
    selection,
  } = controller;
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
        <ViewLayout
          name="tree"
          parts={{
            header: (
              <PinnedTree
                slot="header"
                tree={{ ...treeControls, ...pinnedHeader, sections: visibleHeaderSections }}
                onReorderSections={onReorderSections}
              />
            ),
            navigation: isSidenav ? <TreeModeReturn workbench={workbench} /> : null,
            search: (
              <TreeViewSearch
                instanceId={props.placement?.instanceId}
                workbench={props.resource?.type === "workspace" ? workbench : undefined}
                visible={Boolean(treeRenderer.searchable)}
                placeholder={treeRenderer.searchPlaceholder}
                value={presentation.filter}
                onChange={presentation.setFilter}
              />
            ),
            notice: error && !isSidenav ? <RendererReadNotice initial={initial} error={error} retry={retry} /> : null,
            nodes: (
              <TreeViewport
                scrollRef={scrollRef}
                levelTransition={levelTransition}
                deferRows={levelTransition.depth > 0 ? restore : undefined}
                onScroll={(scrollTop) => {
                  if (!loading) presentation.update({ scrollTop });
                }}
              >
                <TreeViewBody
                  restore={restore}
                  {...treeControls}
                  activeNodeId={selection.activeNodeId}
                  onMoveNode={selection.onMoveNode}
                  onSelectionChange={selection.onSelectionChange}
                  expandedNodeIds={treeState.expandedNodeIds}
                  expandedSectionIds={treeState.expandedSectionIds}
                  loadingContent={props.loadingContent}
                  error={error}
                  loading={loading}
                  moduleLoading={treeState.loading}
                  sections={selection.sections}
                  backgroundContextActions={
                    isSidenav ? undefined : createTreeBackgroundActions(visibleSections, backgroundContextActions)
                  }
                  customizationAvailable={isSidenav}
                  scrollRef={scrollRef}
                  onReorderSections={(nextSectionIds) => onReorderSections("content", nextSectionIds)}
                />
              </TreeViewport>
            ),
            footer: (
              <PinnedTree
                slot="footer"
                tree={{ ...treeControls, ...pinnedFooter, sections: visibleFooterSections }}
                onReorderSections={onReorderSections}
              />
            ),
            dialogs: (
              <>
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
              </>
            ),
          }}
        />
      </Flex>
    </TreeListDragProvider>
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
