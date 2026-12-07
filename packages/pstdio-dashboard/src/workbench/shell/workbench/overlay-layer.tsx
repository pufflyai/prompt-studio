import { ScopedDialogContent, useUiPortalContainer, useUiScope } from "@pstdio/ui";
import { Dialog, DialogBackdrop, DialogClose, DialogTitle } from "@ui-sdk/react/dialog";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { resolveOverlayDialogConfig } from "./overlay-dialog-config";
import "./overlay-dialog.css";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getWorkbenchRenderers, type WorkbenchCore, type WorkbenchWidgetPlacement } from "../../model";
import { toPanelContribution, toPanelInstance } from "../../model/registries/layout/panel-api";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { createOverlayCloseHandler, requestOverlayDismissal } from "./overlay-dismissal";

export { resolveOverlayDialogConfig, type WorkbenchOverlayWidgetConfig } from "./overlay-dialog-config";

/** Restored placements wait for a live owner, without hiding a registered dialog behind them. */
export const resolveActiveOverlayPlacement = (
  placements: WorkbenchWidgetPlacement[],
  activeWidgetId: string | undefined,
  registered: Readonly<Record<string, unknown>>,
) => {
  const eligible = placements.filter((placement) => Boolean(registered[placement.contributionId]));
  return eligible.find((entry) => entry.widgetId === activeWidgetId) ?? eligible[0];
};

export const resolveOverlayDialogRenderState = (
  activePlacement: WorkbenchWidgetPlacement | undefined,
  exitingPlacement: WorkbenchWidgetPlacement | undefined,
) => {
  if (activePlacement) return { open: true, placement: activePlacement };
  if (exitingPlacement) return { open: false, placement: exitingPlacement };
  return undefined;
};

export const resolvePageDialogLayout = (pageDialog: boolean, bodyKind?: string) => {
  const fill = pageDialog && ["dataTable", "kanban", "resourceList", "tree", "file"].includes(bodyKind ?? "");
  return {
    fill,
    contentHeight: fill ? "70dvh" : undefined,
    sizing: pageDialog && !fill ? ("content-height" as const) : undefined,
  };
};

const WorkbenchOverlayFallback = (props: { label: string }) => (
  <section
    aria-label={props.label}
    className="dashboard-row"
    style={{
      justifyContent: "center",
      height: "100%",
      width: "100%",
      color: "var(--ui-muted-foreground)",
      padding: "var(--pstdio-space-xl)",
    }}
  >
    <WorkbenchIcon name="circle-alert" size={20} />
  </section>
);

interface PageDialogBodyProps {
  fill: boolean;
  children: ReactNode;
}

const PageDialogBody = (props: PageDialogBodyProps) => {
  const { fill, children } = props;
  return (
    <ScrollArea className="workbench-page-dialog-body" data-fill={fill || undefined}>
      <ScrollAreaViewport>
        <ScrollAreaContent>{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="vertical">
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};

const PageDialogHeader = ({ title, closable }: { title: string; closable: boolean }) => (
  <header className="workbench-dialog-header">
    <DialogTitle>{title}</DialogTitle>
    {closable ? (
      <DialogClose aria-label={`Close ${title}`} render={<SdkButton data-variant="ghost" data-size="xs" />}>
        <X aria-hidden size={14} />
      </DialogClose>
    ) : null}
  </header>
);

interface WorkbenchOverlayLayerProps {
  workbench: WorkbenchCore;
}

const useOverlayTransition = (activePlacement: WorkbenchWidgetPlacement | undefined) => {
  const [exitingPlacement, setExitingPlacement] = useState<WorkbenchWidgetPlacement | undefined>();
  const contentRef = useRef<HTMLDivElement>(null);

  const renderState = resolveOverlayDialogRenderState(activePlacement, exitingPlacement);
  const exitingWidgetId = activePlacement ? undefined : exitingPlacement?.widgetId;

  useEffect(() => {
    if (activePlacement) setExitingPlacement(undefined);
  }, [activePlacement]);

  useLayoutEffect(() => {
    if (!exitingWidgetId) return;
    let active = true;
    // A finished CSS animation can precede a presence listener in WebKit. Its
    // completion promise also handles cancellation and already-finished exits.
    const animations = contentRef.current?.getAnimations() ?? [];
    void Promise.all(animations.map((animation) => animation.finished.catch(() => undefined))).then(() => {
      if (active) setExitingPlacement((current) => (current?.widgetId === exitingWidgetId ? undefined : current));
    });
    return () => {
      active = false;
    };
  }, [exitingWidgetId]);

  return { renderState, contentRef, setExitingPlacement };
};

const dialogModality = (modal: boolean, preventScroll: boolean, trapFocus: boolean) => {
  if (!trapFocus) return false;
  return modal && preventScroll ? true : "trap-focus";
};

export const WorkbenchOverlayLayer = (props: WorkbenchOverlayLayerProps) => {
  const { workbench } = props;
  const container = useUiPortalContainer();
  const active = useUiScope()?.active ?? true;
  const overlayRegion = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.overlay);
  const widgets = useWorkbenchStore(workbench.layout.store, (state) => state.widgets);
  const renderers = useWorkbenchStore(getWorkbenchRenderers(workbench).store, (state) => state.renderers);
  useWorkbenchStore(getWorkbenchRenderers(workbench).store, (state) => state.refreshKeys);
  const activePlacement = resolveActiveOverlayPlacement(overlayRegion.widgets, overlayRegion.activeWidgetId, widgets);
  const { renderState, contentRef, setExitingPlacement } = useOverlayTransition(activePlacement);

  if (!renderState) return null;

  const { open, placement } = renderState;
  const widget = widgets[placement.contributionId];
  if (!widget) return null;
  const overlayConfig = resolveOverlayDialogConfig(placement, widget.config);
  const {
    contentHeight,
    contentMaxHeight,
    contentMinHeight,
    contentWidth,
    contentMaxWidth,
    showHeader,
    ...dialogRootConfig
  } = overlayConfig;
  const renderer = renderers[widget.rendererId];
  const canCloseOverlay = open && placement.closable === true;
  const closeLabel = placement.title ?? widget?.title ?? "overlay";
  const pageDialog = Boolean(placement.pageContext);
  const pageHeader = pageDialog && showHeader !== false;
  const pageLayout = resolvePageDialogLayout(pageDialog, workbench.views.getView(placement.viewId ?? "")?.body.kind);

  const body = renderer ? (
    (renderer.render({
      workbench,
      panel: toPanelContribution(widget),
      instance: toPanelInstance(placement),
      refresh: () => undefined,
      sizing: pageLayout.sizing,
    }) as ReactNode)
  ) : (
    <WorkbenchOverlayFallback label={`No renderer registered for ${widget.rendererId}.`} />
  );

  const handleOpenChange = createOverlayCloseHandler({ workbench, placement, open, onExit: setExitingPlacement });

  const { modal, preventScroll, trapFocus, closeOnEscape, closeOnInteractOutside } = dialogRootConfig;

  return (
    <Dialog
      container={container}
      open={active && open}
      modal={dialogModality(modal, preventScroll, trapFocus)}
      closeOnOutsidePress={closeOnInteractOutside}
      onOpenChange={(nextOpen, details) => {
        if (!nextOpen) requestOverlayDismissal(details, canCloseOverlay, closeOnEscape, handleOpenChange);
      }}
    >
      <DialogBackdrop className="workbench-overlay-backdrop" />
      <ScopedDialogContent
        contentRef={contentRef}
        role={dialogRootConfig.role}
        aria-modal={modal || undefined}
        aria-label={closeLabel}
        className="workbench-overlay-content"
        data-size={dialogRootConfig.size}
        data-placement={dialogRootConfig.placement ?? "top"}
        data-prevent-scroll={preventScroll || undefined}
        data-scroll-behavior={dialogRootConfig.scrollBehavior}
        data-motion={dialogRootConfig.motionPreset ?? "scale"}
        style={{
          height: contentHeight ?? pageLayout.contentHeight,
          maxHeight: contentMaxHeight,
          minHeight: contentMinHeight,
          width: contentWidth,
          maxWidth: contentMaxWidth,
        }}
      >
        {pageDialog ? (
          <>
            {pageHeader ? <PageDialogHeader title={closeLabel} closable={canCloseOverlay} /> : null}
            <PageDialogBody fill={pageLayout.fill}>{body}</PageDialogBody>
          </>
        ) : (
          body
        )}
        {canCloseOverlay && !pageHeader && showHeader !== false ? (
          <DialogClose
            aria-label={`Close ${closeLabel}`}
            className="workbench-dialog-close"
            render={<SdkButton data-variant="ghost" data-size="xs" />}
          >
            <X aria-hidden size={14} />
          </DialogClose>
        ) : null}
      </ScopedDialogContent>
    </Dialog>
  );
};
