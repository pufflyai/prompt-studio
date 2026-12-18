import type { ResourceRef } from "@pstdio/sdk/extensions";
import { type ReaderContext, readAcrossHosts } from "./connection";
import { gitHubApi } from "./github-api";
import { requireKnownHost, runGithub } from "./github-process";
import { type GithubIdentity, parsePullRequest, parseRun, pullRequestLabel } from "./identity";

interface PullRequest {
  url: string;
  state: string;
  isDraft?: boolean;
  isInMergeQueue?: boolean;
  reviewDecision?: string | null;
}

interface Run {
  url: string;
  status: string;
  conclusion?: string | null;
}

const indicator = (label: string, icon: string, color: string) => ({ label, icon, color });
const queued = () => indicator("Queued", "clock", "fg.warning");

export const prIndicator = (pr: Partial<PullRequest>) => {
  if (pr.state === "MERGED") return indicator("Merged", "git-merge", "purple.fg");
  if (pr.state === "CLOSED") return indicator("Closed", "git-pull-request-closed", "fg.error");
  if (pr.isDraft) return indicator("Draft", "git-pull-request-draft", "fg.muted");
  if (pr.isInMergeQueue) return queued();
  if (pr.reviewDecision === "CHANGES_REQUESTED")
    return indicator("Changes requested", "message-square-warning", "fg.error");
  if (pr.reviewDecision === "APPROVED") return indicator("Approved", "git-pull-request-arrow", "fg.success");
  if (pr.reviewDecision === "REVIEW_REQUIRED") return indicator("Review required", "git-pull-request", "fg.warning");
  return indicator("Open", "git-pull-request", "fg.success");
};

export const runIndicator = (run: Partial<Run>) => {
  switch (run.conclusion || run.status) {
    case "success":
      return indicator("Succeeded", "circle-check", "fg.success");
    case "failure":
      return indicator("Failed", "circle-x", "fg.error");
    case "timed_out":
      return indicator("Timed out", "timer-off", "fg.error");
    case "action_required":
      return indicator("Action required", "circle-alert", "fg.warning");
    case "startup_failure":
      return indicator("Startup failed", "circle-x", "fg.error");
    case "cancelled":
      return indicator("Cancelled", "circle-stop", "fg.muted");
    case "skipped":
      return indicator("Skipped", "circle-slash", "fg.muted");
    case "stale":
      return indicator("Stale", "history", "fg.muted");
    case "neutral":
      return indicator("Neutral", "circle-minus", "fg.muted");
    case "in_progress":
      return indicator("Running", "loader-circle", "fg.info");
    case "waiting":
      return indicator("Waiting", "circle-pause", "fg.warning");
    case "queued":
    case "requested":
    case "pending":
      return queued();
  }
};

type Context = ReaderContext;
type Scoped = Context & { grant?: string };
type Status = {
  label?: string;
  indicator: ReturnType<typeof indicator>;
  metadata: NonNullable<ResourceRef["metadata"]>;
};

// Display hints only. Evidence and merge decisions never read this cache.
const cache = new Map<
  string,
  { expires: number; lastStarted: number; value?: Status; pending?: Promise<Map<string, Status>> }
>();
const key = (ctx: Scoped, id: string) => JSON.stringify([ctx.projectId, ctx.grant, id]);
const cached = (ctx: Scoped, id: string) => {
  const item = cache.get(key(ctx, id));
  if (item && item.expires > Date.now()) return item;
};

const queryGroup = async (
  ctx: Scoped,
  prs: boolean,
  items: GithubIdentity[],
  deadline: number,
  onStart: () => void,
) => {
  const { host, repository, number } = items[0]!;
  await requireKnownHost(ctx, host, deadline);
  const [owner, name] = repository.split("/");
  // IDs and repository components are validated by the URL parser before interpolation.
  const fields = items
    .map(
      (item) => `pr${item.number}:pullRequest(number:${item.number}){url state reviewDecision isDraft isInMergeQueue}`,
    )
    .join(" ");
  const query = `query {repository(owner:"${owner}",name:"${name}"){${fields}}}`;
  type Body = { data?: { repository?: Record<string, PullRequest | null> } };

  if (ctx.grant && host === "github.com") {
    const api = gitHubApi(ctx, ctx.grant);
    if (prs) return { body: await api.request<Body>("/graphql", query, deadline, onStart) };
    const data = await api.request<Run & { html_url: string }>(
      `/repos/${repository}/actions/runs/${number}`,
      undefined,
      deadline,
      onStart,
    );
    return { run: { ...data, url: data.html_url } };
  }
  const args = prs
    ? ["graphql", "-f", `query=${query}`]
    : [`repos/${repository}/actions/runs/${number}`, "--jq", "{url:.html_url,status,conclusion}"];
  const response = await runGithub(
    ctx,
    { command: ["gh", "api", "--hostname", host, ...args], env: { GH_PROMPT_DISABLED: "1" } },
    deadline,
    onStart,
  );
  if (prs) return { body: JSON.parse(response.stdout) as Body };
  return { run: response.exitCode === 0 ? (JSON.parse(response.stdout) as Run) : undefined };
};
const readGroup = async (ctx: Scoped, prs: boolean, items: GithubIdentity[], deadline: number, onStart: () => void) => {
  const values = new Map<string, Status>();
  const { run, body } = await queryGroup(ctx, prs, items, deadline, onStart);
  if (run) {
    const status = runIndicator(run);
    if (status && parseRun(run.url)?.id === items[0]!.id)
      values.set(items[0]!.id, {
        indicator: status,
        metadata: { status: run.status, conclusion: run.conclusion ?? null },
      });
    return values;
  }
  // GitHub may return usable siblings alongside a missing or inaccessible PR.
  for (const item of items) {
    const pr = body?.data?.repository?.[`pr${item.number}`];
    if (!pr || !["OPEN", "MERGED", "CLOSED"].includes(pr.state) || parsePullRequest(pr.url)?.id !== item.id) continue;
    const indicator = prIndicator(pr);
    values.set(item.id, {
      indicator,
      label: pullRequestLabel(item, indicator.label),
      metadata: {
        state: pr.state,
        reviewDecision: pr.reviewDecision ?? null,
        isDraft: !!pr.isDraft,
        isInMergeQueue: !!pr.isInMergeQueue,
      },
    });
  }
  return values;
};

export const readStatuses = async (ctx: Context, resources: ResourceRef[]) => {
  const { github, other } = await readAcrossHosts(
    ctx,
    resources,
    (r) => r.id,
    (items, grant) =>
      readScoped({ projectId: ctx.projectId, process: ctx.process, connections: ctx.connections, grant }, items),
  );
  return new Map([...(github ?? []), ...other]);
};

const readScoped = async (ctx: Scoped, resources: ResourceRef[]) => {
  // Retain this page's hits even if their cache entries expire while other lookups finish.
  const snapshot = new Map<string, Status>();
  const groups = new Map<string, GithubIdentity[]>();
  const pending = new Set<Promise<Map<string, Status>>>();
  const deadline = Date.now() + 3500;
  for (const ref of new Map(resources.map((ref) => [ref.id, ref])).values()) {
    const entry = cached(ctx, ref.id);
    if (entry?.value) snapshot.set(ref.id, entry.value);
    if (entry?.pending) pending.add(entry.pending);
    if (entry) continue;
    const pr = ref.type === "pull-request";
    const item = pr ? parsePullRequest(ref.id) : parseRun(ref.id);
    if (!item) continue;
    const group = pr ? `${item.host}/${item.repository}` : item.id;
    const items = groups.get(group) ?? [];
    items.push(item);
    groups.set(group, items);
  }
  // Prioritize reads that never got a process slot last time, even across several busy pages.
  const oldest = (items: GithubIdentity[]) =>
    Math.min(...items.map((item) => cache.get(key(ctx, item.id))?.lastStarted ?? 0));
  for (const items of [...groups.values()].sort((a, b) => oldest(a) - oldest(b))) {
    let lastStarted = oldest(items);
    const request = readGroup(ctx, !!parsePullRequest(items[0]!.id), items, deadline, () => {
      lastStarted = Date.now();
    })
      .catch(() => new Map<string, Status>())
      .then((values) => {
        for (const item of items) {
          if (cache.get(key(ctx, item.id))?.pending !== request) continue;
          const value = values.get(item.id);
          cache.set(key(ctx, item.id), { lastStarted, expires: Date.now() + (value ? 20_000 : 5_000), value });
        }
        while (cache.size > 512) cache.delete(cache.keys().next().value!);
        return values;
      });
    for (const item of items) cache.set(key(ctx, item.id), { lastStarted, expires: deadline, pending: request });
    pending.add(request);
  }
  for (const values of await Promise.all(pending)) {
    for (const [id, value] of values) snapshot.set(id, value);
  }
  return snapshot;
};

export const withStatuses = async (ctx: Context, resources: ResourceRef[]) => {
  const snapshot = await readStatuses(ctx, resources);
  return resources.map((ref) => {
    const current = snapshot.get(ref.id);
    // Keep the view subscribed during a transient outage so the next read can recover.
    const metadata = { ...ref.metadata, ...current?.metadata, liveStatus: true };
    if (!current) return { ...ref, metadata };
    const { icon, color, label } = current.indicator;
    return {
      ...ref,
      icon,
      iconColor: color,
      iconLabel: label,
      label: current.label ?? ref.label,
      metadata,
    };
  });
};
