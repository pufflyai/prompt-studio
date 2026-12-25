import { type CommandContext, defineCommand, l10n, params, type RendererCallback } from "@pstdio/sdk/extensions";
import { ziplineAttributes, ziplineStatuses } from "../apps/zipline-attributes";
import type { IssueStatus } from "../apps/zipline-data";
import { allZiplineIssues } from "../apps/zipline-issues";
import { readExampleState, writeExampleState } from "../example-state";
import { examplesChanged } from "../state-events";

const issueKind = { kind: "resource-kind", id: "zipline.issue" } as const;
type Context = Pick<CommandContext, "storage" | "events" | "extensionId" | "projectId">;
export const readIssues = async (ctx: Pick<Context, "storage">) =>
  allZiplineIssues(await readExampleState(ctx.storage, "zipline"));

const moveIssue = async (ctx: Pick<Context, "storage" | "events">, id: string, status: IssueStatus) => {
  await writeExampleState(ctx.storage, "zipline", [{ path: ["statuses", id], value: status }]);
  await ctx.events.emit(examplesChanged, { name: "zipline" });
};

/** Zipline's own issues, so a change in any Remix layout also moves the card on the Zipline board. */
export const issueRows: RendererCallback<object, { rows: IssueRow[] }> = async (ctx) => ({
  rows: (await readIssues(ctx)).map((issue) => ({
    id: issue.id,
    title: issue.title,
    icon: "circle-dot",
    attributes: {
      id: issue.id,
      status: issue.status,
      priority: issue.priority,
      team: issue.team,
      assignee: issue.assignee,
    },
    resource: {
      type: issueKind.id,
      id: issue.id,
      label: issue.title,
      extensionId: ctx.extensionId,
      projectId: ctx.projectId,
      metadata: { done: issue.status === "Done" },
    },
  })),
});
export interface IssueRow {
  id: string;
  title: string;
  icon: string;
  attributes: { id: string; status: IssueStatus; priority: string; team: string; assignee: string };
  resource: {
    type: string;
    id: string;
    label: string;
    extensionId: string;
    projectId?: string;
    metadata: { done: boolean };
  };
}

export const issueAttributes = ziplineAttributes.map((attribute) =>
  attribute.id === "team" ? { ...attribute, groupable: true } : attribute,
);
export const changeIssue: RendererCallback<{ rowId: string; attributeId: string; value: unknown }, unknown> = async (
  ctx,
  { rowId, attributeId, value },
) => {
  const status = ziplineStatuses.find((item) => item === value);
  if (attributeId !== "status" || !status) throw new Error("Unknown issue status");
  await moveIssue(ctx, rowId, status);
};

/** One command and one Action give every layout below the same row menu. */
export const advanceIssue = defineCommand({
  id: "zipline.issues.advance",
  title: l10n("commands.zipline.advance", "Move to next status"),
  cli: { path: ["zipline", "issues", "advance"] },
  params: { ziplineIssueId: params.text({ required: true, resolvedFrom: "resource" }) },
  async run(ctx, { ziplineIssueId: id }) {
    const issue = (await readIssues(ctx)).find((item) => item.id === id);
    if (!issue) throw new Error(`Unknown issue: ${id}`);
    const status = ziplineStatuses[ziplineStatuses.indexOf(issue.status) + 1] ?? issue.status;
    await moveIssue(ctx, id, status);
    return { id, status };
  },
});
export { issueKind };
