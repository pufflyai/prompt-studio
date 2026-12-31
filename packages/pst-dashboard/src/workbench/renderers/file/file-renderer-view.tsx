import { Box, Button, Center, Flex, Text } from "@chakra-ui/react";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { ViewLayout } from "@pstdio/ui";
import { preloadCodeEditor } from "@pstdio/ui/diff";
import { preloadMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import type { MarkdownEditorProps } from "@pstdio/ui/rich-text";
import { codeLanguageFor, createNativeDocumentKey, pickFileKind } from "pst-api-contracts";
import { Suspense, useEffect, useLayoutEffect, useRef } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type {
  RegisteredFileRendererContribution,
  WorkbenchCore,
  WorkbenchPanelInstance,
  WorkbenchPanelRenderInput,
} from "../../model";
import { getWorkbenchRenderers } from "../../model";
import {
  getFileSectionNavigation,
  resolveFileSectionTargetId,
} from "../../model/registries/renderers/file-section-navigation";
import { boundedResource, setWorkbenchSelection } from "../../model/workbench-context";
import { useMarkdownActivity } from "../../shell/resource-activity/markdown-activity";
import { useOpenPlacementIds } from "../../shell/shared/use-open-placement-ids";
import { createLazyPanel } from "../lazy-panel";
import { usePageParams } from "../use-page-params";
import { useWorkbenchReadNotice } from "../use-workbench-read-notice";
import { getNativeMarkdownConnection, getPublicMarkdownConnection } from "./file-renderer-connections";
import { FileRendererContentView } from "./file-renderer-content";
import { createFileRendererLoadKey, isCurrentLoadedFile } from "./file-renderer-load-key";
import type { LoadedFile } from "./file-renderer-load-state";
import { FileRendererPathHeader } from "./file-renderer-path-header";
import { useFileSectionSelection } from "./file-renderer-sections";
import { FileRendererStatusNotice } from "./file-renderer-status-notice";
import { SelectedTextEditor } from "./selected-text-editor";
import { useFileRendererAuthority } from "./use-file-renderer-authority";
import { useFileRendererBinding } from "./use-file-renderer-binding";
import { openWorkbenchPageLink } from "./workbench-page-link";

const ResourceMarkdownSelectionActions = createLazyPanel(async () => ({
  default: (await import("../../shell/resource-activity/markdown-selection-actions")).ResourceMarkdownSelectionActions,
}));

interface WorkbenchFileRendererViewProps {
  workbench: WorkbenchCore;
  contribution: RegisteredFileRendererContribution;
  // The bound resource (e.g. the open ticket / ticket-file) the load/save
  // commands operate on.
  placement?: WorkbenchPanelInstance;
  presentationInput?: WorkbenchPanelRenderInput;
}
const syncActiveFileSection = (input: {
  workbench: WorkbenchCore;
  navigation: ReturnType<typeof getFileSectionNavigation>;
  sectionId: string | null;
}) => {
  const { workbench, navigation, sectionId } = input;
  if (!navigation || !getWorkbenchRenderers(workbench).getTreeRenderer(navigation.treeId)) return;
  if (sectionId && navigation.anchors.some((anchor) => anchor.id === sectionId)) {
    getWorkbenchRenderers(workbench).setSelectedNode(navigation.treeId, sectionId);
    return;
  }
  const selectedNodeId = getWorkbenchRenderers(workbench).getTreeState(navigation.treeId).selectedNodeId;
  if (selectedNodeId && navigation.anchors.some((anchor) => anchor.id === selectedNodeId)) {
    getWorkbenchRenderers(workbench).setSelectedNode(navigation.treeId, undefined);
  }
};
const getEditorSectionNavigation = (
  workbench: WorkbenchCore,
  navigation: ReturnType<typeof getFileSectionNavigation>,
) => {
  if (!navigation) return undefined;
  const selectedNodeId = getWorkbenchRenderers(workbench).getTreeRenderer(navigation.treeId)
    ? getWorkbenchRenderers(workbench).getTreeState(navigation.treeId).selectedNodeId
    : undefined;
  return {
    anchors: navigation.anchors,
    targetId: resolveFileSectionTargetId(navigation, selectedNodeId),
  };
};
const FileRendererHeader = (props: { instanceId?: string; file: LoadedFile; dirty: boolean }) => {
  const { file, dirty } = props;
  return file.filePath ? (
    <FileRendererPathHeader
      instanceId={props.instanceId}
      fileName={file.fileName ?? file.filePath}
      filePath={file.filePath}
      dirty={dirty}
    />
  ) : null;
};

const useFileWorkbenchSelection = (
  workbench: WorkbenchCore,
  instanceId: string | undefined,
  resource: ResourceRef | undefined,
  documentKey: string,
) => {
  useEffect(() => {
    void documentKey;
    return () => {
      if (instanceId) setWorkbenchSelection(workbench, instanceId);
    };
  }, [workbench, instanceId, documentKey]);
  return (selection: Parameters<NonNullable<MarkdownEditorProps["onSourceSelection"]>>[0], path?: string) => {
    const projectId = workbench.pages.store.getState().projectId;
    const document = projectId && boundedResource(resource, projectId);
    if (instanceId && document)
      setWorkbenchSelection(
        workbench,
        instanceId,
        selection ? { kind: "text", document, documentPath: path?.slice(0, 2048), ...selection } : { kind: "none" },
      );
  };
};

const useFileMarkdownActivity = (
  props: WorkbenchFileRendererViewProps,
  file: LoadedFile | null,
  open: boolean,
  collaborative: boolean,
) => {
  const { workbench, contribution, placement } = props;
  const resource = placement?.resource;
  const documentKey = createNativeDocumentKey({
    fileRendererId: contribution.id,
    resource,
    documentKey: file?.filePath ?? file?.fileName ?? contribution.documentKey?.(resource) ?? "",
  });
  return useMarkdownActivity(workbench, placement, documentKey, open && collaborative);
};

const useFileLoadNotice = (
  props: WorkbenchFileRendererViewProps,
  open: boolean,
  loadKey: string,
  loaded: LoadedFile | null,
  error?: string,
) => {
  useWorkbenchReadNotice(props.workbench, props.contribution.title, {
    scope: loadKey,
    visible: open && props.presentationInput?.visible !== false,
    failed: error !== undefined,
    waiting: !loaded,
  });
};

// The focus plugin mounts once per visit. A refresh within that visit must
// never pull focus back from a control the user chose in the meantime.
const useFileFocusHandoff = (props: WorkbenchFileRendererViewProps, cacheKey: string, open: boolean) => {
  const { workbench } = props;
  const visible = open && props.presentationInput?.visible !== false;
  const focusHandoff = useRef({ cacheKey, attempted: false });
  useLayoutEffect(() => {
    if (!visible || focusHandoff.current.cacheKey !== cacheKey) focusHandoff.current = { cacheKey, attempted: false };
  }, [cacheKey, visible]);
  if (!visible) return undefined;
  return (editor: HTMLElement) => {
    if (focusHandoff.current.attempted) return false;
    focusHandoff.current.attempted = true;
    const panelRegion = props.presentationInput?.panel.region;
    const region = editor.closest("[data-workbench-focus-region]");
    const active = editor.ownerDocument.activeElement;
    return (
      workbench.activation.isActive() &&
      !workbench.keyboard.store.getState().active &&
      workbench.focus.getActiveRegion() === panelRegion &&
      region?.getAttribute("data-workbench-focus-region") === panelRegion &&
      (active === region || active === editor.ownerDocument.body)
    );
  };
};

const useFilePlacementOpen = (props: WorkbenchFileRendererViewProps) => {
  const { workbench } = props;
  const hostedOpen = props.presentationInput?.placementOpen;
  const openPlacements = useOpenPlacementIds(
    workbench,
    hostedOpen === undefined && Boolean(props.placement?.placementIdentity),
  );
  if (!props.placement?.placementIdentity) return true;
  if (hostedOpen !== undefined) return hostedOpen;
  // A file in another view's Panel is open while the tab that shows them is open.
  const { instanceId, menuOwnerWidgetId } = props.placement;
  return openPlacements.has(instanceId) || (menuOwnerWidgetId !== undefined && openPlacements.has(menuOwnerWidgetId));
};

// A declared metadata key can be a file path or an opaque document ID. Only
// speculate on code for known languages. The read still decides access and presentation.
const editorPreload = (hint: unknown) => {
  if (typeof hint !== "string") return preloadMarkdownEditor;
  const kind = pickFileKind(hint, undefined);
  if (kind === "image" || kind === "video") return;
  return kind === "code" && codeLanguageFor(hint) !== "plaintext" ? preloadCodeEditor : preloadMarkdownEditor;
};

const usePendingEditor = (props: WorkbenchFileRendererViewProps, pending: boolean) => {
  const { contribution, presentationInput, placement } = props;
  const key = contribution.documentMetadataKey;
  const visible = presentationInput?.visible !== false;
  const load =
    pending && visible && contribution.documentKey
      ? editorPreload(key && placement?.resource?.metadata?.[key])
      : undefined;
  useEffect(() => {
    void load?.().catch(() => {});
  }, [load]);
};

export const WorkbenchFileRendererView = (props: WorkbenchFileRendererViewProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, contribution } = props;
  const resource = props.placement?.resource;
  const instanceId = props.placement?.instanceId;
  const open = useFilePlacementOpen(props);
  const position = props.placement?.position;
  const sectionNavigation = getFileSectionNavigation(resource);
  const requestedSection = props.placement?.section;
  const targetAnchor = requestedSection?.anchors.at(-1);
  const editorSectionNavigation =
    requestedSection && targetAnchor
      ? { anchors: [...requestedSection.anchors], targetId: targetAnchor.id }
      : getEditorSectionNavigation(workbench, sectionNavigation);
  const pageParams = usePageParams(workbench, props.placement);
  const queryScope = contribution.queryScope ?? { projectId: resource?.projectId };
  const authority = useFileRendererAuthority(workbench, queryScope);
  const documentKey = createFileRendererLoadKey({
    fileRendererId: contribution.id,
    resource,
    pageParams,
    documentKey: contribution.documentKey?.(resource),
  });
  const reportSelection = useFileWorkbenchSelection(workbench, instanceId, resource, documentKey);
  const scopeIdentity = [queryScope.projectId, queryScope.extensionId, resource?.device?.ownerId, resource?.device?.id];
  const cacheKey = `${documentKey}:${JSON.stringify(scopeIdentity)}`;
  const loadKey = `${cacheKey}:${authority.generation}`;
  const manualSave = contribution.saveMode === "manual";
  const { loaded, error, editState, controllerRef, retryReadRef } = useFileRendererBinding({
    workbench,
    contribution,
    resource,
    pageParams,
    placement: props.placement,
    loadKey,
    cacheKey,
    manualSave,
    authority,
  });
  const rendererRef = useRef<HTMLDivElement>(null);
  const focusOnOpen = useFileFocusHandoff(props, cacheKey, open);
  useFileSectionSelection(workbench, resource, sectionNavigation);
  const currentLoaded = isCurrentLoadedFile(loaded, loadKey) ? loaded : null;
  usePendingEditor(props, open && !currentLoaded);
  const loadError = error?.loadKey === loadKey ? error.message : undefined;
  useFileLoadNotice(props, open, loadKey, currentLoaded, loadError);
  const connectDocument = getNativeMarkdownConnection(contribution, currentLoaded, resource, pageParams);
  const connectText = getPublicMarkdownConnection(contribution, currentLoaded, props.presentationInput, pageParams);
  const commentActions = useFileMarkdownActivity(props, currentLoaded, open, Boolean(connectText || connectDocument));
  if (currentLoaded?.textEditor)
    return <SelectedTextEditor {...props} open={open} content={currentLoaded} pageParams={pageParams} />;
  if (loadError && !currentLoaded) {
    return (
      <Center h="full" minH="0" bg="bg" p="md" flexDirection="column" gap="sm">
        <Text color="fg.muted">{loadError}</Text>
        <Button size="xs" variant="subtle" onClick={() => retryReadRef.current?.()}>
          {translate("retry")}
        </Button>
      </Center>
    );
  }
  // The key must carry the document identity, not just the contribution: two
  // documents from the same renderer both start at revision 1, so keying on the
  // contribution alone reuses the editor and keeps showing the previous file.
  let editorKey = currentLoaded ? `${currentLoaded.loadKey}:${currentLoaded.editorRevision}` : "";
  const sharedEditor = connectText ?? connectDocument;
  if (sharedEditor && currentLoaded) editorKey = currentLoaded.loadKey;
  const errorNotice = (
    <FileRendererStatusNotice
      state={editState}
      loadError={loadError}
      retryRead={() => retryReadRef.current?.()}
      retrySave={() => controllerRef.current?.retry()}
    />
  );
  if (!open && editState.removed) return errorNotice;
  return (
    <Flex
      direction="column"
      h="full"
      minH="0"
      bg="bg"
      onKeyDownCapture={(event) => {
        if (manualSave && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          event.stopPropagation();
          controllerRef.current?.flush();
        }
      }}
    >
      <ViewLayout
        name="file"
        parts={{
          header: currentLoaded && !sharedEditor && (
            <FileRendererHeader instanceId={instanceId} file={currentLoaded} dirty={manualSave && editState.dirty} />
          ),
          editor: (
            <Box flex="1" minH="0">
              <FileRendererContentView
                presence={workbench.presence}
                open={open}
                content={currentLoaded}
                position={position}
                editorKey={editorKey}
                focusOnOpen={focusOnOpen}
                errorNotice={errorNotice}
                selectionToolbar={
                  <Suspense fallback={null}>
                    <ResourceMarkdownSelectionActions
                      workbench={workbench}
                      placement={props.placement}
                      activity={commentActions}
                      documentPath={currentLoaded?.filePath}
                    />
                  </Suspense>
                }
                onOpenLink={(href) => openWorkbenchPageLink(workbench, href)}
                onSourceSelection={(selection) => reportSelection(selection, currentLoaded?.filePath)}
                contributionCanSave={Boolean(contribution.save)}
                onActiveSectionChange={
                  sectionNavigation
                    ? (sectionId) => syncActiveFileSection({ workbench, navigation: sectionNavigation, sectionId })
                    : undefined
                }
                onChange={(value) => controllerRef.current?.handleChange(value)}
                rendererRef={rendererRef}
                sectionNavigation={editorSectionNavigation}
                title={resource?.label ?? contribution.title}
                connectDocument={connectDocument}
                connectText={connectText}
              />
            </Box>
          ),
        }}
      />
    </Flex>
  );
};
