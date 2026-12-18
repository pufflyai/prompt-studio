import { defineCommand, l10n, params, type ResourceRef } from "@pstdio/sdk/extensions";
import { importRun, readRuns } from "./ci-runs";
import { assertGrant } from "./connection";
import { repositoryAccess } from "./github-api";
import { runGithub } from "./github-process";
import { parseRun, runResource } from "./identity";
import { importPullRequest, parsePullRequest, pullRequestResource, readPullRequests } from "./pull-requests";
import { withStatuses } from "./status";

export const importPr = defineCommand({
  id: "pull-requests.import",
  title: l10n("commands.import", "Import pull request"),
  cli: true,
  mutating: true,
  params: { url: params.text({ required: true }) },
  run: (ctx, input) => importPullRequest(ctx, input.url),
});
export const readPrs = defineCommand({
  id: "pull-requests.read",
  title: l10n("commands.read", "Read pull request evidence"),
  cli: true,
  params: { ids: params.json<string[]>() },
  run: (ctx, input) => readPullRequests(ctx, input.ids ?? []),
});

export const importCi = defineCommand({
  id: "ci-runs.import",
  title: l10n("commands.importRun", "Import CI run"),
  cli: true,
  mutating: true,
  params: { url: params.text({ required: true }) },
  run: (ctx, input) => importRun(ctx, input.url),
});
export const readCi = defineCommand({
  id: "ci-runs.read",
  title: l10n("commands.readRun", "Read CI runs"),
  cli: true,
  params: { ids: params.json<string[]>() },
  run: (ctx, input) => readRuns(ctx, input.ids ?? []),
});

export const targetFor = (resource: ResourceRef) => ({ kind: "href" as const, href: resource.id });

const resolveRef = (ref: ResourceRef, projectId: string, extensionId: string) => {
  if (ref.extensionId !== extensionId || (ref.projectId && ref.projectId !== projectId)) return;
  if (ref.type === "pull-request") {
    const pr = parsePullRequest(ref.id);
    if (pr) return pullRequestResource(pr, projectId);
  }
  if (ref.type === "ci-run") {
    const run = parseRun(ref.id);
    if (run) return runResource(run, projectId);
  }
};

export const resolveOpening = defineCommand({
  id: "resolve-opening",
  title: l10n("commands.open", "Open on GitHub"),
  async run(ctx) {
    const ref = ctx.resource && resolveRef(ctx.resource, ctx.projectId, ctx.extensionId);
    return ref ? targetFor(ref) : null;
  },
});

const resolver = (type: "pull-request" | "ci-run") => {
  return defineCommand({
    id: type === "pull-request" ? "pull-requests.resolve" : "ci-runs.resolve",
    title:
      type === "pull-request"
        ? l10n("commands.resolve", "Resolve pull requests")
        : l10n("commands.resolveRun", "Resolve CI runs"),
    params: { resources: params.json<ResourceRef[]>() },
    async run(ctx, input) {
      const refs = (input.resources ?? []).flatMap((ref) => {
        if (ref.type !== type) return [];
        const resource = resolveRef(ref, ctx.projectId, ctx.extensionId);
        return resource ? [resource] : [];
      });
      return (await withStatuses(ctx, refs)).map((resource) => ({ resource, target: targetFor(resource) }));
    },
  });
};
export const resolvePrs = resolver("pull-request");
export const resolveRuns = resolver("ci-run");

export const findMergedPrs = defineCommand({
  id: "pull-requests.find-merged",
  title: l10n("commands.findMerged", "Find merged pull requests for branches"),
  cli: true,
  params: { branches: params.json<string[]>() },
  async run(ctx, input) {
    const home = await ctx.workspaces.getDefault();
    if (!home?.rootPath) return [];
    const results: { branch: string; id: string }[] = [];
    const branches = [...new Set(input.branches ?? [])];
    if (branches.length > 100) throw new Error("Read at most 100 branches.");
    const access = await repositoryAccess(ctx, home.rootPath).catch(() => null);
    if (!access) return [];
    const readBranch = async (branch: string) => {
      if (access.kind === "browser") return access.api.merged(access.origin.repository, branch);
      const result = await runGithub(ctx, {
        command: [
          "gh",
          "pr",
          "list",
          "--head",
          branch,
          "--state",
          "merged",
          "--json",
          "url",
          ...(access.origin ? ["--repo", `${access.origin.host}/${access.origin.repository}`] : []),
        ],
        cwd: home.rootPath!,
      });
      if (result.exitCode !== 0) return [];
      return JSON.parse(result.stdout) as { url: string }[];
    };
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(8, branches.length) }, async () => {
        while (next < branches.length) {
          const branch = branches[next++]!;
          try {
            for (const value of await readBranch(branch)) {
              const pr = parsePullRequest(value.url);
              if (
                pr &&
                (!access.origin || (pr.host === access.origin.host && pr.repository === access.origin.repository))
              )
                results.push({ branch, id: pr.id });
            }
          } catch {
            /* Missing GitHub data cannot establish a merge. */
          }
        }
      }),
    );
    if (access.kind !== "enterprise") await assertGrant(ctx, access.grant);
    return results;
  },
});
