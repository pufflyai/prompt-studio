import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { ziplineStatuses, ziplineTeams } from "./apps/zipline-attributes";
import { isoDay, type ZiplineIssue } from "./apps/zipline-data";
import { attributesOf } from "./apps/zipline-issues";
import { writeIssues } from "./zipline-history";
import { issueResource } from "./zipline-refs";

const optionsOf = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

export const createZiplineIssue = defineCommand({
  id: "zipline.issues.create",
  title: l10n("commands.zipline.create", "Create issue"),
  cli: { path: ["zipline", "issues", "create"] },
  params: {
    title: params.text({ required: true }),
    summary: params.text(),
    attributes: params.json<Record<string, unknown>>(),
    status: params.select({ options: optionsOf(ziplineStatuses) }),
  },
  async run(ctx, input) {
    const title = input.title.trim();
    if (!title) throw new Error("An issue title is required");
    const attributes = input.attributes ?? {};
    const requested = input.status || attributes.status || "Backlog";
    const status = ziplineStatuses.find((item) => item === requested);
    if (!status) throw new Error("Unknown issue status");
    const issue: ZiplineIssue = {
      // Random, so two people can create at once. Short, because tabs and cards show it.
      id: `ZIP-${ctx.storage.records.ids.create().slice(-8).toUpperCase()}`,
      title,
      summary: input.summary?.trim() ?? "",
      status,
      priority: "Medium",
      team: ziplineTeams.find((team) => team === attributes.team) ?? "Product",
      assignee: "Ari Park",
      milestone: "candidate",
      estimate: 3,
      start: isoDay(0),
      due: isoDay(7),
      dependsOn: [],
    };
    await writeIssues(ctx, [
      { path: ["issues", issue.id], value: { ...issue } },
      { path: ["statuses", issue.id], value: issue.status },
    ]);
    return { id: issue.id, title, resource: issueResource(issue, ctx), attributes: attributesOf(issue) };
  },
});

export const ziplineCommands = { "zipline.issues.create": createZiplineIssue };
