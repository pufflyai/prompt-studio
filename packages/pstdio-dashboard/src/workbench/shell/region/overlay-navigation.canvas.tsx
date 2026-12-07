import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Tooltip, UiScopeActivity, useScopedPopover, useUiPortalContainer, useUiScopeViewActivity } from "@pstdio/ui";
import { KanbanRenderer } from "@pstdio/ui/kanban-renderer";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { createPopoverController, Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Activity, useLayoutEffect, useRef, useState } from "react";
import { createWorkbench, type WorkbenchCore } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "../workbench/workbench";

const pageRef = (id: string) => ({ kind: "page", extensionId: "preview", id }) as const;

const Options = (props: { label: string; navigate: () => void }) => {
  const { popover, contentRef } = useScopedPopover();
  return (
    <Popover {...popover}>
      <PopoverTrigger render={<SdkButton />}>{props.label}</PopoverTrigger>
      <PopoverContent ref={contentRef} aria-label={props.label}>
        <SdkButton onClick={props.navigate}>Navigate from options</SdkButton>
      </PopoverContent>
    </Popover>
  );
};

const UncontrolledOptions = (props: { label: string; navigate: () => void }) => {
  const container = useUiPortalContainer();
  const activity = useUiScopeViewActivity();
  const revision = useRef(activity.revision);
  const [controller] = useState(() => createPopoverController());
  useLayoutEffect(() => {
    if (!activity.active || revision.current !== activity.revision) controller.close({ reason: "imperative" });
    revision.current = activity.revision;
  }, [activity.active, activity.revision, controller]);
  return (
    <Popover container={container} controller={controller}>
      <PopoverTrigger render={<SdkButton />}>{props.label}</PopoverTrigger>
      <PopoverContent aria-label={props.label}>
        <SdkButton onClick={props.navigate}>Navigate from options</SdkButton>
      </PopoverContent>
    </Popover>
  );
};

const OverlayControls = (props: { workbench: WorkbenchCore; label: string; destination: string }) => {
  const { workbench, label, destination } = props;
  const navigate = () => void workbench.navigation.openTarget({ kind: "page", page: pageRef(destination) });
  return (
    <div
      className="dashboard-stack"
      style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-xl)", alignItems: "start" }}
    >
      <SdkInput aria-label={`${label} draft`} />
      <Options label={`${label} controlled options`} navigate={navigate} />
      <UncontrolledOptions label={`${label} uncontrolled options`} navigate={navigate} />
      <Tooltip content={`${label} help`}>
        <SdkButton
          onKeyDown={(event) => {
            if (event.key === "n") navigate();
          }}
        >
          {label} help
        </SdkButton>
      </Tooltip>
    </div>
  );
};

const createOverlayWorkbench = () => {
  const workbench = createWorkbench();
  workbench.modes.registerMode({ id: "first", label: "First", chrome: { sidenav: "chrome" }, activate() {} });
  workbench.modes.registerMode({ id: "other", label: "Other", activate() {} });
  workbench.views.registerView({
    id: "status",
    title: "Status help",
    body: {
      kind: "react",
      render: () => (
        <Tooltip content="Status help">
          <SdkButton
            data-size="xs"
            onKeyDown={(event) => {
              if (event.key === "n") void workbench.navigation.openTarget({ kind: "page", page: pageRef("other") });
            }}
          >
            Status help
          </SdkButton>
        </Tooltip>
      ),
    },
  });
  workbench.statusBar.registerItem({
    id: "status",
    viewId: "status",
    slot: "leading",
    isVisible: () => workbench.modes.getActiveModeId() === "first",
  });
  workbench.views.registerView({
    id: "chrome",
    title: "Chrome",
    body: { kind: "react", render: () => <OverlayControls workbench={workbench} label="Chrome" destination="other" /> },
  });
  workbench.views.registerView({
    id: "main",
    title: "Main",
    body: { kind: "react", render: () => <OverlayControls workbench={workbench} label="Main" destination="two" /> },
  });
  workbench.views.registerView({
    id: "destination",
    title: "Destination",
    body: { kind: "react", render: () => <p>Destination page</p> },
  });
  workbench.views.registerView({
    id: "suspended",
    title: "Suspended",
    body: {
      kind: "react",
      render: (input) => (
        <Activity mode={input.visible ? "visible" : "hidden"}>
          <UiScopeActivity active>
            <OverlayControls workbench={workbench} label="Suspended" destination="two" />
            <KanbanRenderer rows={[]} attributes={[]} storageKey="overlay-navigation-collection" />
          </UiScopeActivity>
        </Activity>
      ),
    },
  });
  const pageViews: Record<string, string> = { one: "main", suspended: "suspended" };
  for (const id of ["one", "two", "other", "suspended"]) {
    workbench.pages.registerPage({
      id,
      ref: pageRef(id),
      path: id,
      modeId: id === "other" ? "other" : "first",
      main: { kind: "view", view: { kind: "view", id: pageViews[id] ?? "destination" }, cardinality: "one" },
      slots: [],
    });
  }
  workbench.pageLocations.switchProject("overlay-navigation");
  // The overlay cases interact with Main and the active chrome at thumbnail widths.
  workbench.layout.setSidePanelMode("closed");
  void workbench.navigation.openTarget({ kind: "page", page: pageRef("one") });
  return workbench;
};

const OverlayNavigation = () => {
  const [workbench] = useState(createOverlayWorkbench);
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: 0, height: "100dvh" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-lg)" }}>
          {["one", "two", "other", "suspended"].map((id) => (
            <SdkButton
              key={id}
              onClick={() => void workbench.navigation.openTarget({ kind: "page", page: pageRef(id) })}
            >
              Page {id}
            </SdkButton>
          ))}
        </div>
        <Workbench workbench={workbench} />
      </div>
    </WorkbenchThemeProvider>
  );
};

export default {
  title: "UI V1/Product/Workbench/Navigation/Overlay dismissal",
  component: OverlayNavigation,
  fullscreen: true,
  description:
    "Navigate from an open popover, or press N on a focused help trigger. Returning preserves drafts and leaves overlays closed.",
} satisfies CanvasMeta<typeof OverlayNavigation>;

export const Navigation: CanvasFrame<typeof OverlayNavigation> = {};
