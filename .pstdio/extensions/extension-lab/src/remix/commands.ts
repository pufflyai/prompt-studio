import {
  type CommandContext,
  defineCommand,
  type JsonObject,
  l10n,
  params,
  type ResourceRef,
  type ResourceResolution,
} from "@pstdio/sdk/extensions";
import type { DashboardDefinition } from "@pstdio/ui/dashboard-renderer";
import { ziplineStatuses, ziplineTeams } from "../apps/zipline-attributes";
import { milestones } from "../apps/zipline-data";
import { readExampleState, writeExampleState } from "../example-state";
import { examplesChanged } from "../state-events";
import { editIssue, readIssues } from "../zipline-history";
import { issueKind, issueResource } from "../zipline-refs";
import { mergeChanges } from "./merge-changes";
import { issueRef, openIssue } from "./refs";
import { importSampleActivity } from "./sample-activity";

export const findIssue = async (ctx: Pick<CommandContext, "storage">, id: string | undefined) =>
  (await readIssues(ctx)).find((issue) => issue.id === id);

export const readRelease = defineCommand({
  id: "remix.release",
  title: l10n("commands.remix.release", "Read the release"),
  cli: { path: ["remix", "release"] },
  run: async (ctx) => ({
    issues: await readIssues(ctx),
    dashboard: (await readExampleState(ctx.storage, "remix")).dashboard,
  }),
});

export const saveDashboard = defineCommand({
  id: "remix.dashboard.save",
  title: l10n("commands.remix.saveDashboard", "Save the release dashboard"),
  params: { dashboard: params.json<DashboardDefinition, { required: true }>({ required: true }) },
  async run(ctx, { dashboard }) {
    await writeExampleState(ctx.storage, "remix", [{ path: ["dashboard"], value: dashboard as unknown as JsonObject }]);
    await ctx.events.emit(examplesChanged, { name: "remix" });
  },
});

/** Reads the Activity the platform keeps for each issue and joins it into one feed, newest first. */
export const listActivity = defineCommand({
  id: "remix.activity",
  title: l10n("commands.remix.activity", "List release activity"),
  cli: { path: ["remix", "activity"] },
  async run(ctx) {
    await importSampleActivity(ctx);
    const issues = await readIssues(ctx);
    const pages = await Promise.all(
      issues.map((issue) => ctx.activity.query({ resource: issueRef(issue.id, ctx), limit: 30 })),
    );
    return pages
      .flatMap(({ items }, index) => mergeChanges(items).map((entry) => ({ entry, title: issues[index]!.title })))
      .sort((a, b) => b.entry.createdAt.localeCompare(a.entry.createdAt))
      .slice(0, 30);
  },
});

export type ActivityEntry = Awaited<ReturnType<typeof listActivity.run>>[number];

/** Moves an issue on the plan, the way dragging a card does. */
export const planIssue = defineCommand({
  id: "remix.plan.move",
  title: l10n("commands.remix.plan", "Move an issue on the plan"),
  params: {
    id: params.text({ required: true }),
    milestone: params.text({ required: true }),
    team: params.text({ required: true }),
  },
  async run(ctx, input) {
    const milestone = milestones.find(({ id }) => id === input.milestone)?.id;
    const team = ziplineTeams.find((name) => name === input.team);
    if (!milestone || !team) throw new Error("Unknown milestone or team");
    await editIssue(ctx, input.id, { milestone, team });
  },
});

/** One command and one Action give every card, row and page of an issue the same menu entry. */
export const advanceIssue = defineCommand({
  id: "zipline.issues.advance",
  title: l10n("commands.zipline.advance", "Move to next status"),
  cli: { path: ["zipline", "issues", "advance"] },
  params: { ziplineIssueId: params.text({ required: true, resolvedFrom: "resource" }) },
  async run(ctx, { ziplineIssueId: id }) {
    const issue = await findIssue(ctx, id);
    if (!issue) throw new Error(`Unknown issue: ${id}`);
    const status = ziplineStatuses[ziplineStatuses.indexOf(issue.status) + 1] ?? issue.status;
    await editIssue(ctx, id, { status });
    return { id, status };
  },
});

/** Keeps the title and Actions of an open issue current. */
export const resolveIssue = defineCommand({
  id: "zipline.issues.resolve",
  title: l10n("commands.zipline.resolve", "Resolve issue"),
  async run(ctx) {
    await importSampleActivity(ctx);
    const issue = await findIssue(ctx, ctx.resource?.id);
    return issue ? issueResource(issue, ctx) : null;
  },
});
/** Lets the platform check an issue before it reads or saves Activity, and open it from a link. */
export const resolveIssues = defineCommand({
  id: "zipline.issues.resolve-many",
  title: l10n("commands.zipline.resolveMany", "Resolve issues"),
  params: { resources: params.json<ResourceRef[]>() },
  async run(ctx, { resources = [] }) {
    const issues = new Map((await readIssues(ctx)).map((issue) => [issue.id, issue]));
    return resources.flatMap<ResourceResolution>(({ type, id }) => {
      const issue = type === issueKind.id ? issues.get(id) : undefined;
      if (!issue) return [];
      const resource = issueResource(issue, ctx);
      return [{ resource, target: openIssue(resource) }];
    });
  },
});

export const remixCommands = {
  "remix.release": readRelease,
  "remix.dashboard.save": saveDashboard,
  "remix.activity": listActivity,
  "remix.plan.move": planIssue,
  "zipline.issues.advance": advanceIssue,
  "zipline.issues.resolve": resolveIssue,
  "zipline.issues.resolve-many": resolveIssues,
};
