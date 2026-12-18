import { defineCommand, l10n, params, type ResourceRef } from "@pstdio/sdk/extensions";
import { type GithubIdentity, parsePullRequest, parseRun, pullRequestResource, runResource } from "./identity";
import { type Check, readPullRequests } from "./pull-requests";

const checkRuns = (pr: GithubIdentity, checks: Check[]) => {
  const urls = new Map<string, GithubIdentity>();
  for (const check of checks) {
    const run = parseRun(check.detailsUrl ?? "");
    if (run?.host === pr.host && run.repository === pr.repository) urls.set(run.id, run);
  }
  return [...urls.values()];
};

export const link = defineCommand({
  id: "link",
  title: l10n("commands.link", "Link pull request or CI run"),
  cli: true,
  mutating: true,
  params: {
    url: params.text({ required: true }),
    from: params.json<ResourceRef, { required: true }>({ required: true }),
    role: params.select({
      options: [
        { label: "Context", value: "context" },
        { label: "Result", value: "result" },
      ],
    }),
    includeRuns: params.boolean(),
  },
  async run(ctx, { url, from, role, includeRuns }) {
    if (
      !from ||
      typeof from.type !== "string" ||
      !from.type.trim() ||
      typeof from.id !== "string" ||
      !from.id.trim() ||
      (from.projectId !== undefined && from.projectId !== ctx.projectId)
    )
      throw new Error("Provide one source resource from this project.");
    const pr = parsePullRequest(url);
    const run = parseRun(url);
    let resource: ResourceRef;
    if (pr) resource = pullRequestResource(pr, ctx.projectId);
    else if (run) resource = runResource(run, ctx.projectId);
    else throw new Error("Use a GitHub pull request or Actions run URL.");
    let runs: ResourceRef[] = [];
    if (includeRuns) {
      if (!pr) throw new Error("Including runs requires a pull request URL.");
      const [data] = await readPullRequests(ctx, [pr.id]);
      if (!data || "error" in data) throw new Error("Could not read the pull request checks. Check GitHub access.");
      runs = checkRuns(pr, data.statusCheckRollup ?? []).map((item) => runResource(item, ctx.projectId));
      if (runs.length > 99) throw new Error("Link at most 99 CI runs with a pull request.");
    }
    ctx.signal.throwIfAborted();
    await ctx.resources.addAnchors(from, [
      { ...resource, role: role === "result" ? "result" : "context" },
      ...runs.map((item) => ({ ...item, role: "context" as const })),
    ]);
    return { resource, runs };
  },
});
