import { resourceKey } from "@pstdio/sdk/extensions";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench, type ResourceRef, type WorkbenchCore } from "../../model";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../shell/workbench/workbench";

const inspectorPlacementId = "guide.inspector";
const branches = {
  main: {
    type: "branch",
    id: "main",
    label: "main",
  },
  release: {
    type: "branch",
    id: "release",
    label: "release",
  },
} as const satisfies Record<string, ResourceRef>;
const inspectBranch = (workbench: WorkbenchCore, resource: ResourceRef) => {
  workbench.shellPlacements.openPlacement({
    placementId: inspectorPlacementId,
    resource,
    title: resource.label,
  });
};
const BranchLauncher = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-2xl)" }}>
      <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
        Branches
      </p>
      <p style={{ color: "var(--ui-muted-foreground)" }}>
        The inspector declares <code>cardinality: "one"</code>. Opening another branch rebinds the same instance instead
        of adding a tab.
      </p>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
        <SdkButton data-size="sm" onClick={() => inspectBranch(workbench, branches.main)}>
          Inspect main
        </SdkButton>
        <SdkButton data-size="sm" onClick={() => inspectBranch(workbench, branches.release)}>
          Inspect release
        </SdkButton>
      </div>
    </div>
  );
};
const createResourceRebindWorkbench = () => {
  const workbench = createWorkbench();
  workbench.views.registerView({
    id: "guide.branches",
    title: "Branches",
    body: {
      kind: "react",
      render: ({ workbench }) => <BranchLauncher workbench={workbench} />,
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: "guide.branches",
    item: {
      kind: "view",
      presence: "fixed",
      view: {
        kind: "view",
        id: "guide.branches",
      },
    },
    region: "main",
  });
  workbench.views.registerView({
    id: "guide.branch-inspector",
    title: "Branch inspector",
    body: {
      kind: "react",
      render: ({ instance }) => (
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-2xl)" }}>
          <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
            {instance.resource?.label}
          </p>
          <p style={{ color: "var(--ui-muted-foreground)" }}>Bound resource: {resourceKey(instance.resource)}</p>
        </div>
      ),
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: inspectorPlacementId,
    item: {
      kind: "binding",
      binding: {
        kinds: [
          {
            kind: "resource-kind",
            id: "branch",
          },
        ],
        view: {
          kind: "view",
          id: "guide.branch-inspector",
        },
        cardinality: "one",
      },
    },
    region: "secondary",
  });
  return workbench;
};
export const ResourceRebindExample = () => {
  const [workbench] = useState(createResourceRebindWorkbench);
  return (
    <WorkbenchThemeProvider>
      <div
        style={{
          height: "480px",
          minHeight: "360px",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          overflow: "hidden",
        }}
      >
        <Workbench workbench={workbench} />
      </div>
    </WorkbenchThemeProvider>
  );
};
