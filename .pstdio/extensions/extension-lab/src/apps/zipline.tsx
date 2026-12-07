import { Badge, Button, Text } from "@chakra-ui/react";
import type { PageRef, ResourceRef } from "@pstdio/sdk/extensions";
import { createExampleStore, initials, useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { exampleDefaults } from "../state-defaults";
import type { ExampleViewInput } from "../view-context";
import { type IssueStatus, type ZiplineIssue, ziplineIssues } from "./zipline-data";

const _page: PageRef = { extensionId: "pstdio.extension-lab", kind: "page", id: "zipline-resource" };
const _resource = (issue: ZiplineIssue): ResourceRef => ({ type: "zipline.issue", id: issue.id, label: issue.title });
export const ziplineStore = createExampleStore("zipline", exampleDefaults.zipline);
const statusIcons: Record<IssueStatus, string> = {
  Backlog: "Circle",
  "In progress": "CircleDotDashed",
  Done: "CircleCheckBig",
};
const _statusColors: Record<IssueStatus, string> = { Backlog: "gray", "In progress": "purple", Done: "green" };
const nextStatuses: Record<IssueStatus, IssueStatus> = {
  Backlog: "In progress",
  "In progress": "Done",
  Done: "Backlog",
};

export const IssueInspector = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(ziplineStore);
  const issue = ziplineIssues.find((item) => item.id === input.resource?.id);
  if (!issue) return null;
  const status = state.statuses[issue.id];
  const nextStatus = nextStatuses[status];
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflowY: "auto",
        padding: "var(--pstdio-space-2xl)",
        gap: "var(--pstdio-space-3xl)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
          <Text color="fg.muted" textStyle="paragraph/S/regular">
            {issue.id}
          </Text>
          <Badge variant="outline">{issue.team}</Badge>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
        <Text textStyle="heading/L/semibold">{issue.title}</Text>
        <Text color="fg.muted" textStyle="paragraph/M/regular">
          {issue.summary}
        </Text>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
        <Text textStyle="label/XS" color="fg.muted">
          STATUS
        </Text>
        <Button
          aria-label={`Change status from ${status} to ${nextStatus}`}
          variant="subtle"
          justifyContent="flex-start"
          onClick={() => ziplineStore.setState({ statuses: { ...state.statuses, [issue.id]: nextStatus } })}
        >
          <ExampleIcon name={statusIcons[status]} />
          <p style={{ flex: "1", textAlign: "left" }}>{status}</p>
          <ExampleIcon name="ChevronRight" color="fg.muted" />
        </Button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
        <Text textStyle="label/XS" color="fg.muted">
          DETAILS
        </Text>
        {[
          ["Priority", issue.priority],
          ["Assignee", issue.assignee],
          ["Team", issue.team],
        ].map(([label, value]) => (
          <div
            key={label}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
            }}
          >
            <Text color="fg.muted" textStyle="paragraph/S/regular">
              {label}
            </Text>
            <Text textStyle="paragraph/S/semibold">{value}</Text>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
        <Text textStyle="label/XS" color="fg.muted">
          ACTIVITY
        </Text>
        <div style={{ display: "flex", gap: "var(--pstdio-space-md, 0.5rem)", alignItems: "start" }}>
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
            <Text textStyle="paragraph/XS/semibold">{initials(issue.assignee)}</Text>
          </div>
          <Text textStyle="paragraph/S/regular">
            <span style={{ fontWeight: 600 }}>{issue.assignee}</span> moved this issue to {status}.
          </Text>
        </div>
      </div>
    </div>
  );
};

export const IssueCount = () => {
  const state = useExampleStore(ziplineStore);
  const open = Object.values(state.statuses).filter((status) => status !== "Done").length;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--pstdio-space-md, 0.5rem)",
        height: "100%",
        paddingInline: "var(--pstdio-space-lg)",
      }}
    >
      <ExampleIcon name="ListChecks" size={12} />
      <Text textStyle="paragraph/XS/regular">{open} open issues</Text>
    </div>
  );
};
