import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import {
  createWorkbench,
  type LayoutPersistenceAdapter,
  type LayoutScope,
  type WorkbenchCore,
  type WorkbenchLayout,
  type WorkbenchModuleContribution,
} from "../../model";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";

const PANEL_WIDGET_ID = "layout-scope.example.panel";
const SECONDARY_WIDGET_ID = "layout-scope.example.secondary";
const SIDENAV_WIDGET_ID = "layout-scope.example.sidenav";
const SCOPES: Array<{
  id: LayoutScope;
  label: string;
}> = [
  {
    id: "project/demo/mode/tickets/resource/ticket:PS-100",
    label: "Ticket PS-100",
  },
  {
    id: "project/demo/mode/tickets/resource/ticket:PS-200",
    label: "Ticket PS-200",
  },
  {
    id: "project/demo/mode/tickets/aggregate/tickets",
    label: "Tickets aggregate",
  },
];
const setSecondaryOpen = (workbench: WorkbenchCore, open: boolean) => {
  workbench.shell.setRegionOpen("secondary", open);
};
const createInMemoryAdapter = () => {
  const layouts = new Map<string, WorkbenchLayout>();
  return {
    layout: {
      getLayout: (scope) => layouts.get(scope ?? "__global__"),
      setLayout: (layout, scope) => {
        layouts.set(scope ?? "__global__", structuredClone(layout));
      },
    } satisfies LayoutPersistenceAdapter,
  };
};
interface SwitcherPanelProps {
  workbench: WorkbenchCore;
}
const SwitcherPanel = (props: SwitcherPanelProps) => {
  const { workbench } = props;
  const secondarySize = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.secondary.size);
  const secondaryOpen = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.secondary.visible);
  // `getPersistenceScope` lives outside the store; mirror it in local state so
  // the button highlight reflects switches even when scoped layouts coincide.
  const [activeScope, setActiveScope] = useState<LayoutScope | undefined>(() => workbench.layout.getPersistenceScope());
  const switchTo = (scope: LayoutScope) => {
    workbench.layout.setPersistenceScope(scope, {
      carryRegionState: ["sidenav"],
    });
    setActiveScope(scope);
  };
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-2xl)" }}>
      <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
        Scoped layout persistence
      </p>
      <p className="dashboard-text-body" style={{ fontWeight: 400 }}>
        Ticket resources and the aggregate page keep independent Main/Secondary Panel state. The project-owned Sidenav
        is carried across every switch without remounting.
      </p>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
        {SCOPES.map((scope) => (
          <SdkButton
            key={scope.label}
            onClick={() => switchTo(scope.id)}
            data-size="sm"
            data-variant={scope.id === activeScope ? "solid" : "outline"}
          >
            Switch to {scope.label}
          </SdkButton>
        ))}
      </div>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
        <SdkButton
          data-size="sm"
          onClick={() => workbench.layout.setRegionSize("secondary", (secondarySize ?? 240) + 40)}
        >
          Secondary +40
        </SdkButton>
        <SdkButton
          data-size="sm"
          onClick={() => workbench.layout.setRegionSize("secondary", Math.max(160, (secondarySize ?? 240) - 40))}
        >
          Secondary -40
        </SdkButton>
        <SdkButton data-size="sm" onClick={() => setSecondaryOpen(workbench, !secondaryOpen)}>
          Toggle secondary
        </SdkButton>
      </div>
      <div>
        <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
          Active scope
        </p>
        <code>{activeScope ?? "global"}</code>
      </div>
      <div>
        <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
          Resource-owned state
        </p>
        <p className="dashboard-text-small" style={{ fontWeight: 400 }}>
          secondary open = {String(secondaryOpen)} | size = {String(secondarySize ?? "default")}
        </p>
      </div>
    </div>
  );
};
const SidenavPanel = () => (
  <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", padding: "var(--pstdio-space-xl)" }}>
    <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
      Project Sidenav
    </p>
    <p className="dashboard-text-small" style={{ fontWeight: 400 }}>
      This project-owned chrome stays mounted while resource scopes rotate.
    </p>
  </div>
);
export const createLayoutScopeExampleModule = (): WorkbenchModuleContribution => ({
  id: "layout-scope.example",
  activate(ctx) {
    ctx.views.registerView({
      id: PANEL_WIDGET_ID,
      title: "Scope switcher",
      body: { kind: "react", render: ({ workbench }) => <SwitcherPanel workbench={workbench} /> },
    });
    ctx.shellPlacements.registerPlacement({
      id: PANEL_WIDGET_ID,
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: PANEL_WIDGET_ID,
        },
      },
      region: "main",
    });
    ctx.views.registerView({
      id: SIDENAV_WIDGET_ID,
      title: "Project Sidenav",
      body: { kind: "react", render: () => <SidenavPanel /> },
    });
    ctx.shellPlacements.registerPlacement({
      id: SIDENAV_WIDGET_ID,
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: SIDENAV_WIDGET_ID,
        },
      },
      region: "sidenav",
    });
    ctx.views.registerView({
      id: SECONDARY_WIDGET_ID,
      title: "Resource details",
      body: { kind: "react", render: () => <SidenavPanel /> },
    });
    ctx.shellPlacements.registerPlacement({
      id: SECONDARY_WIDGET_ID,
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: SECONDARY_WIDGET_ID,
        },
      },
      region: "secondary",
    });
  },
});
export const createLayoutScopeExampleWorkbench = () => {
  const persistence = createInMemoryAdapter();
  const workbench = createWorkbench({
    layoutPersistence: persistence.layout,
  });
  workbench.registerModule(createLayoutScopeExampleModule());
  const seedScope = (scope: LayoutScope, secondarySize: number, secondaryOpen: boolean) => {
    workbench.layout.setPersistenceScope(scope);
    workbench.layout.setRegionSize("secondary", secondarySize);
    setSecondaryOpen(workbench, secondaryOpen);
  };
  seedScope(SCOPES[0]!.id, 220, true);
  seedScope(SCOPES[1]!.id, 340, false);
  seedScope(SCOPES[2]!.id, 280, false);
  return workbench;
};
