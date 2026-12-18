import { defineCommand, type ExtensionContextBase, l10n, type ResourceRef } from "@pstdio/sdk/extensions";
import { assertGrant } from "./connection";
import { type RepositoryAccess, repositoryAccess } from "./github-api";
import { githubJson } from "./github-process";
import { type GithubIdentity, parsePullRequest, parseRun, pullRequestResource, runResource } from "./identity";
import { prIndicator, readStatuses, runIndicator } from "./status";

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
const recent = async (ctx: ExtensionContextBase, cwd: string, kind: "pr" | "run", access: RepositoryAccess) => {
  if (access.kind === "browser") {
    const rows = await access.api.recent(access.origin.repository, kind);
    return { rows, connected: true };
  }
  const fields =
    kind === "pr"
      ? "url,title,headRefName,isDraft,reviewDecision,updatedAt"
      : "url,displayTitle,workflowName,headBranch,status,conclusion,updatedAt";
  return {
    rows: await githubJson<Entry[]>(
      ctx,
      [
        kind,
        "list",
        "--limit",
        "20",
        "--json",
        fields,
        ...(access.origin ? ["--repo", `${access.origin.host}/${access.origin.repository}`] : []),
      ],
      cwd,
    ),
    connected: false,
  };
};

const rowFor = (
  resource: ResourceRef,
  identity: GithubIdentity,
  entry?: Entry,
  live?: ReturnType<typeof prIndicator>,
) => {
  let indicator: ReturnType<typeof runIndicator>;
  if (entry) {
    indicator = resource.type === "pull-request" ? (live ?? prIndicator(entry)) : runIndicator(entry);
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
  access?: RepositoryAccess,
) => {
  const rows = new Map<string, { id: string; resource?: ResourceRef; values: Record<string, string> }>();
  const add = (url: string, entry?: Entry, live?: ReturnType<typeof prIndicator>) => {
    const identity = source.parse(url);
    if (!identity || rows.has(identity.id)) return;
    rows.set(identity.id, rowFor(source.resource(identity, ctx.projectId), identity, entry, live));
  };
  if (root && access) {
    try {
      const { rows: entries, connected } = await recent(ctx, root, source.kind, access);
      if (source.kind === "pr" && !connected) {
        // gh pr list omits merge queue membership. Resolve the visible PRs together.
        const refs = entries.flatMap((entry) => {
          const pr = parsePullRequest(entry.url);
          return pr ? [pullRequestResource(pr, ctx.projectId)] : [];
        });
        const statuses = await readStatuses(ctx, refs);
        for (const entry of entries) add(entry.url, entry, statuses.get(source.parse(entry.url)?.id ?? "")?.indicator);
      } else for (const entry of entries) add(entry.url, entry);
    } catch {
      const id = source.label;
      rows.set(id, {
        id,
        values: {
          resource: id,
          title: "Connect GitHub in extension settings and check repository access.",
          status: "Unavailable",
        },
      });
    }
  }
  for (const item of await ctx.storage.collection<GithubIdentity>(source.name).list()) add(item.id);
  return [...rows.values()];
};

const listResources = async (ctx: ExtensionContextBase) => {
  const root = (await ctx.workspaces.getDefault())?.rootPath;
  const saved = async () => ({ rows: (await Promise.all(sources.map((source) => section(ctx, null, source)))).flat() });
  if (!root) return saved();
  const access = await repositoryAccess(ctx, root).catch(() => null);
  if (!access) return saved();
  const groups = await Promise.all(sources.map((source) => section(ctx, root, source, access)));
  try {
    if (access.kind !== "enterprise") await assertGrant(ctx, access.grant);
  } catch {
    return saved();
  }
  return { rows: groups.flat() };
};

export const list = defineCommand({
  id: "list",
  title: l10n("commands.list", "List pull requests and CI runs"),
  cli: true,
  run: listResources,
});
