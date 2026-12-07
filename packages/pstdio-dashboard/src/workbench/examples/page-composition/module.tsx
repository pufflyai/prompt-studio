import type { PageRef } from "@pstdio/sdk/extensions";
import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench, type WorkbenchCore, type WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../shell/workbench/workbench";

const sessionPage: PageRef = { extensionId: "pstdio.preview", kind: "page", id: "session" };
const labPage: PageRef = { extensionId: "pstdio.preview", kind: "page", id: "lab" };
interface PageExample {
  id: string;
  ref: PageRef;
  title: string;
  modeId: "session" | "lab";
  path: string;
  description: string;
  details: readonly string[];
  layout: string;
  sidenav: {
    title: string;
    detail: string;
  };
  auxiliary: {
    region: "side" | "secondary";
    title: string;
    detail: string;
  };
  target: PageRef;
  targetLabel: string;
}
const pages: readonly PageExample[] = [
  {
    id: "session",
    ref: sessionPage,
    title: "Session S-104",
    modeId: "session",
    path: "sessions/S-104",
    description: "Codex is updating the workbench onboarding examples for PS-336.",
    details: ["Task: PS-336", "7 files changed", "Validation: pending"],
    layout: "Main + Side + Secondary",
    sidenav: { title: "Session files", detail: "mode-page.tsx · module.tsx · breadcrumbs.tsx" },
    auxiliary: {
      region: "side",
      title: "Session inspector",
      detail: "Agent output, changed files, and session metadata stay visible at full height.",
    },
    target: labPage,
    targetLabel: "Open Extension Lab",
  },
  {
    id: "lab",
    ref: labPage,
    title: "Extension Lab",
    modeId: "lab",
    path: "extension-lab",
    description: "Inspect the installed Planner extension and its workbench contributions.",
    details: ["Extension: pstdio-planner", "API: 0.1.0", "State: enabled"],
    layout: "Main + Side + Secondary",
    sidenav: { title: "Contributions", detail: "2 pages · 4 views · 6 commands" },
    auxiliary: {
      region: "secondary",
      title: "Validation output",
      detail: "Manifest and contribution checks passed in the bottom panel.",
    },
    target: sessionPage,
    targetLabel: "Return to Session S-104",
  },
];
const PageContent = (props: { input: WorkbenchPanelRenderInput; page: PageExample; showNavigation: boolean }) => {
  const { input, page, showNavigation } = props;
  return (
    <div style={{ height: "100%", padding: "var(--pstdio-space-2xl)", backgroundColor: "var(--ui-background)" }}>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", maxWidth: "560px" }}>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
            <p className="dashboard-label-title" style={{ fontWeight: 600 }}>
              {page.title}
            </p>
            <Badge tone="primary">{page.modeId} mode</Badge>
            <Badge tone="neutral">{page.layout}</Badge>
          </div>
          <p className="dashboard-text-body" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
            {page.description}
          </p>
        </div>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
          {page.details.map((detail) => (
            <p key={detail}>{detail}</p>
          ))}
        </div>
        {showNavigation ? (
          <SdkButton
            onClick={() => input.workbench.pageLocations.navigate({ kind: "page", page: page.target })}
            style={{ alignSelf: "flex-start" }}
          >
            {page.targetLabel}
          </SdkButton>
        ) : null}
      </div>
    </div>
  );
};
const AuxiliaryContent = (props: { detail: string; owner: string; title: string }) => {
  const { detail, owner, title } = props;
  return (
    <div
      className="dashboard-stack"
      style={{
        gap: "var(--pstdio-space-md)",
        height: "100%",
        padding: "var(--pstdio-space-xl)",
        backgroundColor: "var(--ui-background)",
      }}
    >
      <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
        {title}
      </p>
      <p>{detail}</p>
      <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
        Owned by {owner}. It leaves with this page.
      </p>
    </div>
  );
};
const registerPage = (workbench: WorkbenchCore, page: PageExample, showNavigation: boolean) => {
  const mainViewId = `preview.${page.id}.main`;
  const sidenavViewId = `preview.${page.id}.sidenav`;
  const auxiliaryViewId = `preview.${page.id}.${page.auxiliary.region}`;
  workbench.views.registerView({
    id: mainViewId,
    title: page.title,
    body: {
      kind: "react",
      render: (input) => <PageContent input={input} page={page} showNavigation={showNavigation} />,
    },
  });
  workbench.views.registerView({
    id: sidenavViewId,
    title: page.sidenav.title,
    body: {
      kind: "react",
      render: () => <AuxiliaryContent {...page.sidenav} owner={page.title} />,
    },
  });
  workbench.views.registerView({
    id: auxiliaryViewId,
    title: page.auxiliary.title,
    body: {
      kind: "react",
      render: () => <AuxiliaryContent {...page.auxiliary} owner={page.title} />,
    },
  });
  workbench.pages.registerPage({
    id: `preview.${page.id}`,
    ref: page.ref,
    title: page.title,
    path: page.path,
    modeId: page.modeId,
    main: {
      kind: "view",
      view: {
        kind: "view",
        id: mainViewId,
      },
      cardinality: "one",
    },
    slots: [
      {
        id: "context",
        region: page.auxiliary.region === "side" ? "secondary" : "side",
        item: {
          kind: "view",
          view: {
            kind: "view",
            id: sidenavViewId,
          },
          presence: "fixed",
        },
      },
      {
        id: page.auxiliary.region === "side" ? "inspector" : "output",
        region: page.auxiliary.region,
        item: {
          kind: "view",
          view: {
            kind: "view",
            id: auxiliaryViewId,
          },
          presence: "open",
        },
      },
    ],
  });
};
interface PageCompositionWorkbenchOptions {
  projectId?: string;
  showNavigation?: boolean;
  defaultPage?: PageRef;
}
export const createPageCompositionWorkbench = (options: PageCompositionWorkbenchOptions = {}) => {
  const { projectId = "preview", showNavigation = true, defaultPage = sessionPage } = options;
  const workbench = createWorkbench({ defaultPage });
  workbench.modes.registerMode({ id: "session", label: "Session", activate: () => undefined });
  workbench.modes.registerMode({ id: "lab", label: "Extension Lab", activate: () => undefined });
  for (const page of pages) registerPage(workbench, page, showNavigation);
  workbench.pageLocations.switchProject(projectId);
  return workbench;
};
const WorkbenchExampleFrame = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  return (
    <div
      style={{
        height: "420px",
        minHeight: "360px",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
        overflow: "hidden",
      }}
    >
      <Workbench workbench={workbench} />
    </div>
  );
};
export const PageCompositionExample = () => {
  const [sessionWorkbench] = useState(() =>
    createPageCompositionWorkbench({
      projectId: "preview-session-composition",
      showNavigation: false,
      defaultPage: sessionPage,
    }),
  );
  const [labWorkbench] = useState(() =>
    createPageCompositionWorkbench({
      projectId: "preview-lab-composition",
      showNavigation: false,
      defaultPage: labPage,
    }),
  );
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-3xl)" }}>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
          <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
            Session composition: full-height Side panel
          </p>
          <WorkbenchExampleFrame workbench={sessionWorkbench} />
        </div>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
          <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
            Extension Lab composition: bottom Secondary panel
          </p>
          <WorkbenchExampleFrame workbench={labWorkbench} />
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};
export const PageReplacementExample = () => {
  const [workbench] = useState(() => createPageCompositionWorkbench());
  return (
    <WorkbenchThemeProvider>
      <WorkbenchExampleFrame workbench={workbench} />
    </WorkbenchThemeProvider>
  );
};
