import { defineCommand, type ExtensionContextBase, l10n, type ResourceRef } from "@pstdio/sdk/extensions";
import { catalogIds } from "./catalog";
import { githubJson } from "./github-process";
import { type GithubIdentity, parsePullRequest, parseRun, pullRequestResource, runResource } from "./identity";
import { cachedIndicator, prIndicator, runIndicator, withStatuses } from "./status";

interface Entry {
  url: string;
  title?: string;
  displayTitle?: string;
  workflowName?: string;
  headRefName?: string;
  headBranch?: string;
  isDraft?: boolean;
  reviewDecision?: string;
  status?: string;
  conclusion?: string;
  updatedAt: string;
}
const recent = async (ctx: ExtensionContextBase, cwd: string, kind: "pr" | "run") => {
  const fields =
    kind === "pr"
      ? "url,title,headRefName,isDraft,reviewDecision,updatedAt"
      : "url,displayTitle,workflowName,headBranch,status,conclusion,updatedAt";
  return githubJson<Entry[]>(ctx, [kind, "list", "--limit", "20", "--json", fields], cwd);
};

const rowFor = (ctx: ExtensionContextBase, resource: ResourceRef, identity: GithubIdentity, entry?: Entry) => {
  let indicator: ReturnType<typeof runIndicator>;
  if (entry) {
    indicator =
      resource.type === "pull-request"
        ? (cachedIndicator(ctx, resource.id) ?? prIndicator(entry))
        : runIndicator(entry);
  }
  const values = {
    resource: resource.type === "pull-request" ? `PR #${identity.number}` : `CI ${identity.number}`,
    repository: identity.repository,
    title: entry?.title || [...new Set([entry?.workflowName, entry?.displayTitle].filter(Boolean))].join(" · "),
    branch: entry?.headRefName || entry?.headBranch || "",
    status: indicator?.label ?? entry?.status ?? "Saved",
    updated: entry?.updatedAt || "",
  };
  const display = indicator
    ? { ...resource, icon: indicator.icon, iconColor: indicator.color, iconLabel: indicator.label }
    : resource;
  return { id: resource.id, resource: display, values };
};

const sources = [
  { kind: "pr", label: "Pull requests", name: "pull-requests", parse: parsePullRequest, resource: pullRequestResource },
  { kind: "run", label: "CI runs", name: "ci-runs", parse: parseRun, resource: runResource },
] as const;

const section = async (
  ctx: ExtensionContextBase,
  root: string | null | undefined,
  source: (typeof sources)[number],
) => {
  const rows = new Map<string, { id: string; resource?: ResourceRef; values: Record<string, string> }>();
  const add = (url: string, entry?: Entry) => {
    const identity = source.parse(url);
    if (!identity || rows.has(identity.id)) return;
    rows.set(identity.id, rowFor(ctx, source.resource(identity, ctx.projectId), identity, entry));
  };
  if (root) {
    try {
      const entries = await recent(ctx, root, source.kind);
      if (source.kind === "pr") {
        // gh pr list omits merge queue membership. Resolve the visible PRs together.
        const refs = entries.flatMap((entry) => {
          const pr = parsePullRequest(entry.url);
          return pr ? [pullRequestResource(pr, ctx.projectId)] : [];
        });
        await withStatuses(ctx, refs);
      }
      for (const entry of entries) add(entry.url, entry);
    } catch {
      const id = source.label;
      rows.set(id, {
        id,
        values: {
          resource: id,
          title: "Check the repository and sign in with gh auth login.",
          status: "Unavailable",
        },
      });
    }
  }
  for await (const id of catalogIds(ctx.storage, source.name)) add(id);
  return [...rows.values()];
};

const listResources = async (ctx: ExtensionContextBase) => {
  const root = (await ctx.workspaces.getDefault())?.rootPath;
  const groups = await Promise.all(sources.map((source) => section(ctx, root, source)));
  return { rows: groups.flat() };
};

export const list = defineCommand({
  id: "list",
  title: l10n("commands.list", "List pull requests and CI runs"),
  cli: true,
  run: listResources,
});
