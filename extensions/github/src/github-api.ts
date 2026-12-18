import { assertGrant, github, githubGrant, type ReaderContext } from "./connection";
import { limited, requireKnownHost, runGithub } from "./github-process";
import { type GithubIdentity, parsePullRequest } from "./identity";
import type { Check, PullRequestEvidence } from "./pull-requests";

interface Run {
  id: number;
  html_url: string;
  name: string;
  display_title: string;
  run_attempt: number;
  head_sha: string;
  head_branch: string;
  event: string;
  status: string;
  conclusion: string;
  updated_at: string;
}
interface Job {
  name: string;
  status: string;
  conclusion: string;
  steps?: { name: string; conclusion: string }[];
}
type Pull = Omit<PullRequestEvidence, "statusCheckRollup"> & {
  url: string;
  commits: {
    nodes: {
      commit: {
        statusCheckRollup?: {
          contexts: { nodes: Check[]; pageInfo?: { hasNextPage: boolean; endCursor: string } };
        } | null;
      };
    }[];
  };
};
export const gitHubApi = (ctx: ReaderContext, grant: string) => {
  const request = async <T>(path: string, query?: string, deadline?: number, onStart?: () => void) =>
    limited(
      async (timeoutMs) => {
        const response = await ctx.connections.request<T>(github.id, {
          method: query ? "POST" : "GET",
          path,
          timeoutMs: timeoutMs ?? 20000,
          headers: { "user-agent": "Prompt-Studio", accept: "application/vnd.github+json" },
          ...(query && { body: { query } }),
        });
        if (response.status !== 200) throw Error("Check that Prompt Studio Connect is installed on this repository.");
        await assertGrant(ctx, grant);
        return response.body;
      },
      deadline,
      onStart,
    );

  const repositoryQuery = async <T>(repository: string, fields: string) => {
    const [owner, name] = repository.split("/");
    const query = `query {repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){${fields}}}`;
    const result = await request<{ data?: { repository?: T }; errors?: unknown[] }>("/graphql", query);
    if (!result.data?.repository || result.errors?.length)
      throw Error("GitHub could not read this repository. Check repository access.");
    return result.data.repository;
  };
  const pulls = async <T>(repository: string, filter: string, fields: string) => {
    const response = await repositoryQuery<{ pullRequests: { nodes: T[] } }>(
      repository,
      `pullRequests(${filter}){nodes{${fields}}}`,
    );
    return response.pullRequests.nodes;
  };
  const pull = async (item: GithubIdentity) => {
    const checks: Check[] = [];
    let cursor: string | undefined;
    let firstHead: string | undefined;
    for (let page = 0; page < 10; page++) {
      const after = cursor ? `,after:${JSON.stringify(cursor)}` : "";
      const fields = `pullRequest(number:${item.number}){
        url title author{login} headRefName headRefOid baseRefName state isDraft reviewDecision mergeable mergeCommit{oid}
        commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100${after}){
          nodes{... on CheckRun{name status conclusion detailsUrl} ... on StatusContext{context state}}
          pageInfo{hasNextPage endCursor}
        }}}}}
      }`;
      const { pullRequest: pr } = await repositoryQuery<{ pullRequest: Pull }>(item.repository, fields);
      if (!pr || parsePullRequest(pr.url)?.id !== item.id || (firstHead && firstHead !== pr.headRefOid))
        throw Error("GitHub returned a different pull request or revision.");
      firstHead = pr.headRefOid;
      const { commits, ...evidence } = pr;
      const contexts = commits.nodes[0]?.commit.statusCheckRollup?.contexts;
      checks.push(...(contexts?.nodes ?? []));
      if (!contexts?.pageInfo?.hasNextPage) return { ...evidence, statusCheckRollup: checks };
      cursor = contexts.pageInfo.endCursor;
    }
    throw Error("Too many checks to read complete pull request evidence.");
  };
  const run = async (item: GithubIdentity) => {
    const path = `/repos/${item.repository}/actions/runs/${item.number}`;
    const value = await request<Run>(path);
    const jobs: Job[] = [];
    for (let page = 1; page <= 10; page++) {
      const result = await request<{ jobs: Job[]; total_count: number }>(
        `${path}/attempts/${value.run_attempt}/jobs?per_page=100&page=${page}`,
      );
      jobs.push(
        ...result.jobs.map(({ name, status, conclusion, steps }) => ({
          name,
          status,
          conclusion,
          steps: steps?.map(({ name, conclusion }) => ({ name, conclusion })),
        })),
      );
      if (jobs.length >= result.total_count || result.jobs.length < 100)
        return {
          databaseId: value.id,
          url: value.html_url,
          workflowName: value.name,
          displayTitle: value.display_title,
          attempt: value.run_attempt,
          headSha: value.head_sha,
          headBranch: value.head_branch,
          event: value.event,
          status: value.status,
          conclusion: value.conclusion,
          jobs,
        };
    }
    throw Error("Too many jobs to read complete run evidence.");
  };
  const recent = async (repository: string, kind: "pr" | "run") => {
    if (kind === "pr")
      return pulls<{ url: string; updatedAt: string }>(
        repository,
        "first:20,states:[OPEN],orderBy:{field:CREATED_AT,direction:DESC}",
        "url title headRefName isDraft reviewDecision updatedAt state isInMergeQueue",
      );
    const result = await request<{ workflow_runs: Run[] }>(`/repos/${repository}/actions/runs?per_page=20`);
    return result.workflow_runs.map((r) => ({
      url: r.html_url,
      displayTitle: r.display_title,
      workflowName: r.name,
      headBranch: r.head_branch,
      status: r.status,
      conclusion: r.conclusion,
      updatedAt: r.updated_at,
    }));
  };
  const merged = (repository: string, branch: string) =>
    pulls<{ url: string }>(repository, `first:30,states:[MERGED],headRefName:${JSON.stringify(branch)}`, "url");
  return { request, run, pull, recent, merged };
};

// A GitHub.com grant never authorizes other hosts. Use the existing CLI for
// Enterprise remotes and keep a pending sign-in from selecting a different account.
export const repositoryAccess = async (ctx: ReaderContext, cwd: string) => {
  const grant = await githubGrant(ctx).catch(() => null);
  if (grant === undefined) return { kind: "cli" as const };
  const remote = await runGithub(ctx, { command: ["git", "remote", "get-url", "origin"], cwd, timeoutMs: 5000 });
  const match = /^(?:https:\/\/|(?:ssh:\/\/)?git@)([a-z0-9.-]+)[:/]([a-z0-9-]+\/[a-z0-9._-]+?)(?:\.git)?$/i.exec(
    remote.stdout.trim(),
  );
  const identity = match && parsePullRequest(`https://${match[1]}/${match[2]}/pull/1`);
  if (remote.exitCode !== 0 || !identity) throw Error("No GitHub origin found.");
  if (identity.host !== "github.com") {
    await requireKnownHost(ctx, identity.host);
    return { kind: "enterprise" as const, origin: identity };
  }
  if (!grant) throw Error("Finish connecting GitHub in extension settings.");
  return { kind: "browser" as const, origin: identity, grant, api: gitHubApi(ctx, grant) };
};
export type RepositoryAccess = Awaited<ReturnType<typeof repositoryAccess>>;
