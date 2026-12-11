import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import type { IssueStatus, ZiplineIssue } from "./apps/zipline-data";
import { allZiplineIssues, nextZiplineIssueId } from "./apps/zipline-issues";
import { readExampleState, writeExampleState } from "./example-state";
import { examplesChanged } from "./state-events";

export const createZiplineIssue = defineCommand({
  id: "zipline.issues.create",
  title: l10n("commands.zipline.create", "Create issue"),
  cli: { path: ["zipline", "issues", "create"] },
  params: {
    title: params.text({ required: true }),
    summary: params.text(),
    attributes: params.json<Record<string, unknown>>(),
    status: params.select({ options: ["Backlog", "In progress", "Done"].map((value) => ({ value, label: value })) }),
  },
  async run(ctx, input) {
    const title = input.title.trim();
    if (!title) throw new Error("An issue title is required");
    const attributes = input.attributes ?? {};
    const selectedStatus = input.status ?? attributes.status;
    const status = selectedStatus === "" || selectedStatus == null ? "Backlog" : selectedStatus;
    if (!["Backlog", "In progress", "Done"].includes(String(status))) throw new Error("Unknown issue status");
    const issue: ZiplineIssue = {
      id: nextZiplineIssueId(allZiplineIssues(await readExampleState(ctx.storage, "zipline"))),
      title,
      summary: input.summary?.trim() ?? "",
      status: status as IssueStatus,
      priority: "Medium",
      team: typeof attributes.team === "string" ? attributes.team : "Product",
      assignee: "Ari Park",
    };
    await writeExampleState(ctx.storage, "zipline", [
      { path: ["issues", issue.id], value: { ...issue } },
      { path: ["statuses", issue.id], value: issue.status },
    ]);
    await ctx.events.emit(examplesChanged, { name: "zipline" });
    return {
      id: issue.id,
      title: issue.title,
      resource: { type: "zipline.issue", id: issue.id, label: issue.title },
      attributes: { status: issue.status, priority: issue.priority, team: issue.team, assignee: issue.assignee },
    };
  },
});

export const ziplineCommands = { "zipline.issues.create": createZiplineIssue };
