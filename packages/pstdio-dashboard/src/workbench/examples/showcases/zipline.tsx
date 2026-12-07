import type { PageRef, ResourceRef } from "@pstdio/sdk/extensions";
import {
  type AttributeDescriptor,
  type KanbanRendererRow,
  type KanbanRendererSettings,
  NO_GROUPING,
} from "@pstdio/ui/kanban-renderer";
import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { createWorkbench, type WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { createShowcaseStore, initials, useShowcaseStore } from "./showcase-store";
import { ziplineTheme } from "./themes";
import { type IssueStatus, type ZiplineIssue, ziplineIssues } from "./zipline-data";
import { WorkspaceNav, ZiplineRail } from "./zipline-navigation";

const page: PageRef = { extensionId: "preview.showcases", kind: "page", id: "zipline-resource" };
const homePage: PageRef = { ...page, id: "zipline" };
const resource = (issue: ZiplineIssue): ResourceRef => ({ type: "zipline.issue", id: issue.id, label: issue.title });
const store = createShowcaseStore({
  statuses: Object.fromEntries(ziplineIssues.map((issue) => [issue.id, issue.status])) as Record<string, IssueStatus>,
});
const statusIcons: Record<IssueStatus, string> = {
  Backlog: "Circle",
  "In progress": "CircleDotDashed",
  Done: "CircleCheckBig",
};
const statusColors: Record<IssueStatus, string> = { Backlog: "gray", "In progress": "purple", Done: "green" };
const nextStatuses: Record<IssueStatus, IssueStatus> = {
  Backlog: "In progress",
  "In progress": "Done",
  Done: "Backlog",
};
interface ZiplineBoardRow extends KanbanRendererRow {
  attributes: {
    id: string;
    status: IssueStatus;
    priority: ZiplineIssue["priority"];
    team: string;
    assignee: string;
  };
}
const boardAttributes: AttributeDescriptor[] = [
  { id: "id", label: "ID", type: { kind: "string" }, displayable: true },
  {
    id: "status",
    label: "Status",
    type: {
      kind: "enum",
      options: [
        { value: "Backlog", label: "Backlog", color: "gray", icon: "circle" },
        { value: "In progress", label: "In progress", color: "purple", icon: "circle-dot-dashed" },
        { value: "Done", label: "Done", color: "green", icon: "circle-check" },
      ],
    },
    filterable: true,
    groupable: true,
    sortable: true,
    editable: true,
  },
  {
    id: "priority",
    label: "Priority",
    type: {
      kind: "enum",
      options: [
        { value: "High", label: "High", color: "red" },
        { value: "Medium", label: "Medium", color: "yellow" },
        { value: "Low", label: "Low", color: "gray" },
      ],
    },
    filterable: true,
    sortable: true,
    displayable: true,
  },
  {
    id: "team",
    label: "Team",
    type: {
      kind: "enum",
      options: ["Product", "Platform", "Design", "Growth"].map((team) => ({ value: team, label: team })),
    },
    filterable: true,
    groupable: true,
    displayable: true,
  },
  {
    id: "assignee",
    label: "Assignee",
    type: { kind: "user" },
    filterable: true,
    groupable: true,
    displayable: true,
  },
];
const boardSettings = {
  viewMode: "board",
  columnGrouping: "status",
  rowGrouping: NO_GROUPING,
  displayProperties: ["id", "priority", "team", "assignee"],
} satisfies Partial<KanbanRendererSettings>;
const getBoardRows = () => {
  const { statuses } = store.getState();
  return ziplineIssues.map((issue) => ({
    id: issue.id,
    title: issue.title,
    attributes: {
      id: issue.id,
      status: statuses[issue.id],
      priority: issue.priority,
      team: issue.team,
      assignee: issue.assignee,
    },
  })) satisfies ZiplineBoardRow[];
};
const isIssueStatus = (value: unknown): value is IssueStatus =>
  value === "Backlog" || value === "In progress" || value === "Done";
const updateBoardAttribute = (rowId: string, attributeId: string, value: unknown) => {
  if (attributeId !== "status" || !isIssueStatus(value)) return;
  store.setState((state) => ({ ...state, statuses: { ...state.statuses, [rowId]: value } }));
};
const getBoardColumnConfig = (groupKey: string) => ({
  color: isIssueStatus(groupKey) ? statusColors[groupKey] : "gray",
});
const IssueInspector = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const state = useShowcaseStore(store);
  const issue = ziplineIssues.find((item) => item.id === input.instance.resource?.id);
  if (!issue) return null;
  const status = state.statuses[issue.id];
  const nextStatus = nextStatuses[status];
  return (
    <div
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-3xl)", height: "100%", overflowY: "auto", padding: "var(--pstdio-space-2xl)" }}
    >
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <p className="dashboard-text-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
            {issue.id}
          </p>
          <Badge tone="outline">{issue.team}</Badge>
        </div>
        <SdkButton
          aria-label="Close issue inspector"
          data-size="xs"
          data-variant="ghost"
          onClick={() => input.workbench.pageLocations.navigate({ kind: "page", page: homePage })}
        >
          <WorkbenchIcon name="X" />
        </SdkButton>
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-title" style={{ fontWeight: 600 }}>
          {issue.title}
        </p>
        <p className="dashboard-text-body" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
          {issue.summary}
        </p>
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
          STATUS
        </p>
        <SdkButton
          aria-label={`Change status from ${status} to ${nextStatus}`}
          data-variant="subtle"
          onClick={() => store.setState({ statuses: { ...state.statuses, [issue.id]: nextStatus } })}
          style={{ justifyContent: "flex-start" }}
        >
          <WorkbenchIcon name={statusIcons[status]} />
          <p style={{ flex: "1", textAlign: "left" }}>{status}</p>
          <WorkbenchIcon name="ChevronRight" color="fg.muted" />
        </SdkButton>
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
        <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
          DETAILS
        </p>
        {[
          ["Priority", issue.priority],
          ["Assignee", issue.assignee],
          ["Team", issue.team],
        ].map(([label, value]) => (
          <div
            key={label}
            className="dashboard-row"
            style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}
          >
            <p className="dashboard-text-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
              {label}
            </p>
            <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
              {value}
            </p>
          </div>
        ))}
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
          ACTIVITY
        </p>
        <div style={{ display: "flex", alignItems: "start", gap: "var(--ui-spacing)" }}>
          <div
            style={{
              width: "calc(var(--ui-spacing) * 7)",
              height: "calc(var(--ui-spacing) * 7)",
              borderRadius: "9999px",
              backgroundColor: "var(--ui-muted)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <p className="dashboard-text-caption" style={{ fontWeight: 600 }}>
              {initials(issue.assignee)}
            </p>
          </div>
          <p className="dashboard-text-small" style={{ fontWeight: 400 }}>
            <span style={{ fontWeight: 600 }}>{issue.assignee}</span> moved this issue to {status}.
          </p>
        </div>
      </div>
    </div>
  );
};
const IssueCount = () => {
  const state = useShowcaseStore(store);
  const open = Object.values(state.statuses).filter((status) => status !== "Done").length;
  return (
    <div
      className="dashboard-row"
      style={{ gap: "var(--ui-spacing)", height: "100%", paddingInline: "var(--pstdio-space-lg)" }}
    >
      <WorkbenchIcon name="ListChecks" size={12} />
      <p className="dashboard-text-caption" style={{ fontWeight: 400 }}>
        {open} open issues
      </p>
    </div>
  );
};
export const createZiplineWorkbench = () => {
  const workbench = createWorkbench({ defaultPage: homePage, initialSidePanelMode: "floating" });
  workbench.themes.register([ziplineTheme]);
  workbench.modes.registerMode({
    id: "zipline",
    label: "Zipline",
    chrome: { sidenav: "zipline.workspace", activity: "zipline.rail", status: "zipline.count" },
    resourceKinds: ["zipline.issue"],
    regionSettings: {
      sidenav: { size: { defaultPx: 225, minPx: 200, maxPx: 300 }, collapsible: false },
      side: { size: { defaultPx: 360, minPx: 310, maxPx: 440 } },
    },
    activate: () => undefined,
  });
  workbench.views.registerView({
    id: "zipline.rail",
    title: "Zipline",
    body: { kind: "react", render: ({ workbench }) => <ZiplineRail workbench={workbench} /> },
  });
  workbench.views.registerView({
    id: "zipline.workspace",
    title: "Workspace",
    body: { kind: "react", render: () => <WorkspaceNav /> },
  });
  workbench.views.registerView({
    id: "zipline.board",
    title: "My issues",
    icon: "ListTodo",
    body: {
      kind: "kanban",
      resourceKind: "zipline.issue",
      attributes: boardAttributes,
      defaultSettings: boardSettings,
      executeQuery: getBoardRows,
      subscribe: store.subscribe,
      onRowActivate: (row) => {
        const issue = ziplineIssues.find((item) => item.id === row.id);
        if (issue) workbench.pageLocations.navigate({ kind: "page", page, resource: resource(issue) });
      },
      onAttributeChange: updateBoardAttribute,
      getBoardColumnConfig,
      emptyTitle: "No issues",
      emptyDescription: "Change the board filters to see more work.",
    },
  });
  workbench.views.registerView({
    id: "zipline.inspector",
    title: "Issue",
    body: { kind: "react", render: (input) => <IssueInspector input={input} /> },
  });
  workbench.views.registerView({
    id: "zipline.count",
    title: "Issue count",
    body: { kind: "react", render: () => <IssueCount /> },
  });
  workbench.pages.registerPage({
    id: "zipline.home",
    ref: homePage,
    title: "My issues",
    path: "zipline/issues",
    modeId: "zipline",
    main: {
      kind: "view",
      view: {
        kind: "view",
        id: "zipline.board",
      },
      cardinality: "one",
    },
    slots: [],
  });
  workbench.pages.registerPage({
    id: "zipline.resource",
    ref: page,
    title: "My issues",
    path: "zipline/issues/resource",
    modeId: "zipline",
    parentId: "zipline.home",
    resource: {
      kinds: [
        {
          kind: "resource-kind",
          id: "zipline.issue",
        },
      ],
    },
    main: {
      kind: "view",
      view: {
        kind: "view",
        id: "zipline.board",
      },
      cardinality: "one",
    },
    slots: [
      {
        id: "inspector",
        region: "side",
        openOn: "page-resource",
        item: {
          kind: "binding",
          binding: {
            kinds: [
              {
                kind: "resource-kind",
                id: "zipline.issue",
              },
            ],
            view: {
              kind: "view",
              id: "zipline.inspector",
            },
            cardinality: "one",
          },
        },
      },
    ],
  });
  workbench.pageLocations.switchProject("preview-zipline");
  return workbench;
};
