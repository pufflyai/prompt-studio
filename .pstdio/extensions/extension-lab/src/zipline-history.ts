import { applyEditingChanges, type CommandContext, type WebviewEditingChange } from "@pstdio/sdk/extensions";
import { isoDay, milestones, type ZiplineIssue } from "./apps/zipline-data";
import { allZiplineIssues } from "./apps/zipline-issues";
import { readExampleState, writeExampleState } from "./example-state";
import { examplesChanged } from "./state-events";
import { issueResource } from "./zipline-refs";

type Context = Pick<CommandContext, "storage" | "events" | "activity" | "extensionId" | "projectId">;
const tracked = ["status", "priority", "assignee", "milestone", "due", "estimate"] as const;
const valueLabel = (field: string, value: unknown) =>
  field === "milestone" ? milestones.find(({ id }) => id === value)?.label : String(value);

const changesBetween = (before: ZiplineIssue, after: ZiplineIssue) =>
  tracked
    .filter((field) => before[field] !== after[field])
    .map((field) => ({
      field,
      before: before[field],
      after: after[field],
      beforeLabel: valueLabel(field, before[field]),
      afterLabel: valueLabel(field, after[field]),
    }));

export const readIssues = async (ctx: Pick<Context, "storage">) =>
  allZiplineIssues(await readExampleState(ctx.storage, "zipline"));

/** Saves fields of one issue. The status has its own map, because Zipline's board writes it alone. */
export const editIssue = (ctx: Context, id: string, { status, ...fields }: Partial<ZiplineIssue>) =>
  writeIssues(ctx, [
    ...Object.entries(fields).map(([field, value]) => ({ path: ["issues", id, field], value })),
    ...(status ? [{ path: ["statuses", id], value: status }] : []),
  ]);

/**
 * Every write to an issue comes through here, from Zipline and from Remix. It saves the change with the
 * day the issue was finished, then publishes what changed to the issue's own Activity.
 */
export const writeIssues = async (ctx: Context, changes: WebviewEditingChange[]) => {
  const state = await readExampleState(ctx.storage, "zipline");
  const before = new Map(allZiplineIssues(state).map((issue) => [issue.id, issue]));
  const edited = allZiplineIssues(applyEditingChanges(state, changes)).flatMap((issue) => {
    const previous = before.get(issue.id);
    const edits = previous && changesBetween(previous, issue);
    return edits?.length === 0 ? [] : [{ issue, edits, moved: previous?.status !== issue.status }];
  });
  const finished = edited
    .filter(({ moved }) => moved)
    .map(({ issue }) => ({ path: ["completed", issue.id], value: issue.status === "Done" ? isoDay(0) : "" }));
  const saved = await writeExampleState(ctx.storage, "zipline", [...changes, ...finished]);
  try {
    for (const { issue, edits } of edited)
      await ctx.activity.publish(issueResource(issue, ctx), {
        key: ctx.storage.records.ids.create(),
        kind: "change",
        body: edits ? `Changed ${edits.map(({ field }) => field).join(", ")}` : "Created this issue",
        changes: edits,
      });
  } finally {
    // One event, sent last: a view that reads when it hears this finds the issue and its Activity.
    await ctx.events.emit(examplesChanged, { name: "zipline" });
  }
  return saved;
};
