import type { PageRef } from "@pstdio/sdk/extensions";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { createWorkbench } from "../../../model";

const pageRef = (id: string): PageRef => ({ extensionId: "host.breadcrumb-example", kind: "page", id });

interface BreadcrumbPage {
  id: string;
  ref: PageRef;
  title: string;
  icon: string;
  path: string;
  parentId?: string;
}

const breadcrumbPages: readonly BreadcrumbPage[] = [
  {
    id: "host.breadcrumb.root",
    ref: pageRef("root"),
    title: "Prompt Studio",
    icon: "FolderGit2",
    path: "review",
  },
  {
    id: "host.breadcrumb.pull-requests",
    ref: pageRef("pull-requests"),
    title: "Pull requests",
    icon: "GitPullRequest",
    path: "review/pull-requests",
    parentId: "host.breadcrumb.root",
  },
  {
    id: "host.breadcrumb.pull-request",
    ref: pageRef("pull-request"),
    title: "#646 Additive pages",
    icon: "GitPullRequest",
    path: "review/pull-requests/646",
    parentId: "host.breadcrumb.pull-requests",
  },
  {
    id: "host.breadcrumb.files",
    ref: pageRef("files"),
    title: "Files changed",
    icon: "Files",
    path: "review/pull-requests/646/files",
    parentId: "host.breadcrumb.pull-request",
  },
  {
    id: "host.breadcrumb.file",
    ref: pageRef("file"),
    title: "workbench-core.ts",
    icon: "FileCode2",
    path: "review/pull-requests/646/files/workbench-core",
    parentId: "host.breadcrumb.files",
  },
];

export const createBreadcrumbWorkbench = () => {
  const workbench = createWorkbench({ defaultPage: breadcrumbPages[0]!.ref });
  workbench.modes.registerMode({ id: "review", label: "Review", activate: () => undefined });

  for (const page of breadcrumbPages) {
    const viewId = `${page.id}.view`;
    workbench.views.registerView({
      id: viewId,
      title: page.title,
      body: {
        kind: "react",
        render: ({ workbench }) => (
          <div
            className="dashboard-stack"
            style={{
              gap: "var(--pstdio-space-xl)",
              height: "100%",
              padding: "var(--pstdio-space-2xl)",
              backgroundColor: "var(--ui-background)",
            }}
          >
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
              <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
                {page.title}
              </p>
              <p style={{ color: "var(--ui-muted-foreground)" }}>
                This is a real page location. Use Back and Forward in the header to move through the five-page history.
              </p>
            </div>
            <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
              {breadcrumbPages.map((target) => (
                <SdkButton
                  key={target.id}
                  data-size="sm"
                  data-variant="outline"
                  disabled={target.id === page.id}
                  onClick={() => workbench.pageLocations.navigate({ kind: "page", page: target.ref })}
                >
                  Open {target.title}
                </SdkButton>
              ))}
            </div>
          </div>
        ),
      },
    });
    workbench.pages.registerPage({
      id: page.id,
      ref: page.ref,
      title: page.title,
      icon: page.icon,
      path: page.path,
      modeId: "review",
      parentId: page.parentId,
      main: { kind: "view", view: { kind: "view", id: viewId }, cardinality: "one" },
      slots: [],
    });
  }

  workbench.pageLocations.switchProject("breadcrumb-story");
  for (const page of breadcrumbPages.slice(1)) {
    workbench.pageLocations.navigate({ kind: "page", page: page.ref });
  }
  return workbench;
};
