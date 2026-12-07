import { EmptyState, PaletteShortcut, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { useLayoutEffect, useRef } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { numberedTargetShortcut } from "../keybindings/numbered-target-shortcut";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchCompositionRegionPanels } from "../shared/use-workbench-composition-panels";
import { useWorkbenchLocationResource } from "../shared/use-workbench-location-resource";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { listOpenResourceChoices } from "./empty-panel-open-resources";
import { openPanelWidget } from "./panel-widget-open";

interface EmptyPanelProps {
  workbench: WorkbenchCore;
  region: WorkbenchPanelRegion;
}

export const EmptyPanel = (props: EmptyPanelProps) => {
  const { workbench, region } = props;
  const resource = useWorkbenchLocationResource(workbench);
  const panels = useWorkbenchCompositionRegionPanels(workbench, region).addable;
  const bounds = useRef<HTMLDivElement>(null);
  const keyboard = useWorkbenchStore(workbench.keyboard.store, (state) => state);
  const panelIds = panels.map((panel) => panel.panelId).join("\0");
  useLayoutEffect(() => {
    const registration = workbench.keyboard.registerEmptyPanel(region, () => {
      const element = bounds.current;
      if (!element?.getClientRects().length) return undefined;
      const rectangle = element.getBoundingClientRect();
      return { top: rectangle.top, left: rectangle.left };
    });
    return () => registration.dispose();
  }, [workbench, region]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change in card identities changes the numbered targets.
  useLayoutEffect(() => {
    workbench.keyboard.refresh();
  }, [workbench, panelIds]);
  const targets = keyboard.active || keyboard.preview ? workbench.keyboard.listNumberedTargets() : [];
  const { activeModeId, modes } = useWorkbenchStore(workbench.modes.store, (state) => state);
  useWorkbenchStore(workbench.commandPaletteResources.store, (state) => state.providers);
  const openChoices = listOpenResourceChoices(workbench, panels);
  // A declared mode must resolve before its page and available tabs can render.
  if (!activeModeId && Object.keys(modes).length > 0) return null;
  if (!panels.length) return <EmptyState title="No tabs available" />;
  return (
    <div
      ref={bounds}
      className="dashboard-stack"
      style={{ gap: "var(--ui-spacing)", flex: "1", padding: "var(--pstdio-space-3xl)" }}
    >
      <div
        className="dashboard-stack"
        style={{ gap: "var(--ui-spacing)", width: "100%", maxWidth: "32rem", marginInline: "auto" }}
      >
        <fieldset
          aria-label="Available tabs"
          style={{
            display: "grid",
            border: 0,
            padding: 0,
            margin: 0,
            minWidth: 0,
            gridTemplateColumns:
              "repeat(auto-fit, minmax(min(100%, max(14rem, calc((100% - var(--pstdio-space-lg)) / 2))), 1fr))",
            gap: "var(--pstdio-space-lg)",
          }}
        >
          {panels.map((panel) => {
            const shortcut = numberedTargetShortcut(
              keyboard,
              targets.find(
                (target) =>
                  target.kind === "new-tab" && target.region === region && target.panel.panelId === panel.panelId,
              )?.number,
            );
            return (
              <SimpleCard variant="action" asChild key={panel.panelId}>
                <button
                  type="button"
                  aria-label={panel.contribution.title}
                  onClick={() =>
                    openPanelWidget({
                      workbench,
                      widget: panel.contribution,
                      region,
                      resource,
                      pinned: panel.pinned,
                      open: panel.open,
                    })
                  }
                >
                  <SimpleCardBody>
                    <div
                      className="dashboard-row"
                      style={{ gap: "var(--pstdio-space-md)", justifyContent: "space-between" }}
                    >
                      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", minWidth: 0 }}>
                        {panel.contribution.icon ? (
                          <WorkbenchIcon name={panel.contribution.icon} size={14} color="fg.muted" />
                        ) : null}
                        <p
                          className="dashboard-label-body"
                          style={{
                            fontWeight: 400,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {panel.contribution.title}
                        </p>
                      </div>
                      {shortcut ? <PaletteShortcut binding={shortcut} /> : null}
                    </div>
                  </SimpleCardBody>
                </button>
              </SimpleCard>
            );
          })}
          {openChoices.map((choice) => (
            <SimpleCard variant="action" asChild key={`open:${choice.kind}`}>
              <button type="button" aria-label={choice.label} onClick={choice.open}>
                <SimpleCardBody>
                  <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", minWidth: 0 }}>
                    <WorkbenchIcon name={choice.icon ?? "Search"} size={14} color="fg.muted" />
                    <p
                      className="dashboard-label-body"
                      style={{ fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    >
                      {choice.label}
                    </p>
                  </div>
                </SimpleCardBody>
              </button>
            </SimpleCard>
          ))}
        </fieldset>
      </div>
    </div>
  );
};
