import { resourceKey } from "@pstdio/sdk/extensions";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench, type ResourceRef, type WorkbenchCore, type WorkbenchPanelRegion } from "../../model";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../shell/workbench/workbench";

const documentPlacementId = "guide.document";
const inspectorPlacementId = "guide.branch-inspector";
const newDocumentCommandId = "guide.new-document";
const documents = {
  alpha: {
    type: "document",
    id: "alpha",
    label: "Alpha.md",
  },
  beta: {
    type: "document",
    id: "beta",
    label: "Beta.md",
  },
  gamma: {
    type: "document",
    id: "gamma",
    label: "Gamma.md",
  },
} as const satisfies Record<string, ResourceRef>;
const branches = {
  main: {
    type: "branch",
    id: "main",
    label: "main",
  },
  release: {
    type: "branch",
    id: "release",
    label: "release/v0.31",
  },
} as const satisfies Record<string, ResourceRef>;
const openDocument = (
  workbench: WorkbenchCore,
  resource: ResourceRef,
  open: "pin" | "preview",
  region?: WorkbenchPanelRegion,
) => {
  const identity = workbench.shellPlacements.openPlacement({
    placementId: documentPlacementId,
    resource,
    title: resource.label,
    open,
    region,
  });
  return identity;
};
const inspectBranch = (workbench: WorkbenchCore, resource: ResourceRef) => {
  workbench.shellPlacements.openPlacement({
    placementId: inspectorPlacementId,
    resource,
    title: `Inspect ${resource.label}`,
  });
};
const DocumentLauncher = (props: { showCardinalityComparison: boolean; workbench: WorkbenchCore }) => {
  const { showCardinalityComparison, workbench } = props;
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-2xl)" }}>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
        <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
          Resource cardinality
        </p>
        <p style={{ color: "var(--ui-muted-foreground)" }}>
          One placement replaces its resource. The other keeps a tab for every open document.
        </p>
      </div>
      {showCardinalityComparison ? (
        <div
          className="dashboard-stack"
          style={{
            gap: "var(--pstdio-space-lg)",
            borderWidth: "1px",
            borderStyle: "solid",
            borderColor: "var(--pstdio-border-subtle)",
            padding: "var(--pstdio-space-xl)",
          }}
        >
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
            <code>cardinality: "one"</code>
            <p style={{ color: "var(--ui-muted-foreground)" }}>One inspector tab follows the latest branch.</p>
          </div>
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
            <SdkButton data-size="sm" data-variant="outline" onClick={() => inspectBranch(workbench, branches.main)}>
              Inspect main
            </SdkButton>
            <SdkButton data-size="sm" data-variant="outline" onClick={() => inspectBranch(workbench, branches.release)}>
              Inspect release/v0.31
            </SdkButton>
          </div>
        </div>
      ) : null}
      <div
        className="dashboard-stack"
        style={{
          gap: "var(--pstdio-space-lg)",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          padding: "var(--pstdio-space-xl)",
        }}
      >
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
          <code>cardinality: "many"</code>
          <p style={{ color: "var(--ui-muted-foreground)" }}>
            Pinned documents stay open. The unpinned preview is reused.
          </p>
        </div>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
          <SdkButton data-size="sm" onClick={() => void workbench.commands.executeCommand(newDocumentCommandId)}>
            New document
          </SdkButton>
          <SdkButton data-size="sm" onClick={() => openDocument(workbench, documents.alpha, "preview")}>
            Preview Alpha
          </SdkButton>
          <SdkButton data-size="sm" onClick={() => openDocument(workbench, documents.beta, "preview")}>
            Preview Beta
          </SdkButton>
          <SdkButton data-size="sm" onClick={() => openDocument(workbench, documents.gamma, "preview")}>
            Preview Gamma
          </SdkButton>
          <SdkButton
            data-size="sm"
            data-variant="outline"
            onClick={() => openDocument(workbench, documents.alpha, "pin")}
          >
            Pin Alpha
          </SdkButton>
          <SdkButton
            data-size="sm"
            data-variant="outline"
            onClick={() => openDocument(workbench, documents.beta, "pin")}
          >
            Pin Beta
          </SdkButton>
        </div>
      </div>
    </div>
  );
};
export const createResourceTabsWorkbench = (showCardinalityComparison = false) => {
  const workbench = createWorkbench({ regionSettings: { secondary: { alwaysShowTabs: true } } });
  let nextDocumentNumber = 1;
  workbench.commands.registerCommand(
    { id: newDocumentCommandId, label: "New document" },
    {
      execute: (_args, context) => {
        const number = nextDocumentNumber++;
        return openDocument(
          workbench,
          { type: "document", id: `new-${number}`, label: `Document ${number}.md` },
          "pin",
          context?.region,
        );
      },
    },
  );
  workbench.views.registerView({
    id: "guide.documents",
    title: "Documents",
    body: {
      kind: "react",
      render: ({ workbench }) => (
        <DocumentLauncher workbench={workbench} showCardinalityComparison={showCardinalityComparison} />
      ),
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: "guide.documents",
    item: {
      kind: "view",
      presence: "fixed",
      view: {
        kind: "view",
        id: "guide.documents",
      },
    },
    region: "main",
  });
  workbench.views.registerView({
    id: "guide.document-view",
    title: "Document",
    body: {
      kind: "react",
      render: ({ instance }) => (
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-2xl)" }}>
          <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
            {instance.resource?.label}
          </p>
          <p style={{ color: "var(--ui-muted-foreground)" }}>{resourceKey(instance.resource)}</p>
        </div>
      ),
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: documentPlacementId,
    item: {
      kind: "binding",
      binding: {
        kinds: [
          {
            kind: "resource-kind",
            id: "document",
          },
        ],
        view: {
          kind: "view",
          id: "guide.document-view",
        },
        cardinality: "many",
        add: { kind: "command", target: { command: { kind: "command", id: newDocumentCommandId } } },
      },
    },
    region: "secondary",
  });
  if (showCardinalityComparison) {
    workbench.views.registerView({
      id: "guide.branch-inspector",
      title: "Branch inspector",
      body: {
        kind: "react",
        render: ({ instance }) => (
          <div
            className="dashboard-stack"
            style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-2xl)" }}
          >
            <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
              {instance.resource?.label}
            </p>
            <p style={{ color: "var(--ui-muted-foreground)" }}>
              This same tab rebinds when you inspect another branch.
            </p>
            <code style={{ alignSelf: "flex-start" }}>{resourceKey(instance.resource)}</code>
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
    inspectBranch(workbench, branches.main);
    openDocument(workbench, documents.alpha, "pin");
    openDocument(workbench, documents.beta, "preview");
  }
  return workbench;
};
export const ResourceTabsExample = (props: { showCardinalityComparison?: boolean }) => {
  const { showCardinalityComparison = false } = props;
  const [workbench] = useState(() => createResourceTabsWorkbench(showCardinalityComparison));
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
