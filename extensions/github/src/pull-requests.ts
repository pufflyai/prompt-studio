import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { pullRequestsChanged } from "./events";
import { gitHubApi } from "./github-api";
import { evidenceReader, githubJson, requireKnownHost } from "./github-process";
import { type GithubIdentity, parsePullRequest, pullRequestResource } from "./identity";

export { parsePullRequest, pullRequestResource };

export interface Check {
  name?: string;
  workflowName?: string;
  status?: string;
  conclusion?: string;
  detailsUrl?: string;
  context?: string;
  state?: string;
}
export interface PullRequestEvidence {
  title: string;
  author?: { login: string } | null;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  state: string;
  isDraft: boolean;
  reviewDecision?: string;
  mergeable: string;
  mergeCommit?: { oid: string } | null;
  statusCheckRollup?: Check[] | null;
}
export const importPullRequest = async (
  ctx: Pick<ExtensionContextBase, "storage" | "events" | "projectId">,
  url: string,
) => {
  const identity = parsePullRequest(url);
  if (!identity) throw new Error("Use a GitHub pull request URL.");
  const created = await ctx.storage.collection<GithubIdentity>("pull-requests").createIfAbsent(identity.id, identity);
  if (created) await ctx.events.emit(pullRequestsChanged, { id: identity.id });
  return pullRequestResource(identity, ctx.projectId);
};

export const readPullRequests = evidenceReader(async (ctx, id, grant) => {
  const identity = parsePullRequest(id);
  if (!identity || identity.id !== id) throw new Error("Invalid pull request identity.");
  await requireKnownHost(ctx, identity.host);
  const value =
    grant && identity.host === "github.com"
      ? await gitHubApi(ctx, grant).pull(identity)
      : await githubJson<PullRequestEvidence>(ctx, [
          "pr",
          "view",
          id,
          "--json",
          "title,author,headRefName,headRefOid,baseRefName,mergeable,statusCheckRollup,state,mergeCommit,isDraft,reviewDecision",
        ]);
  if (!value.headRefOid || !value.state || !value.baseRefName)
    throw new Error("GitHub returned incomplete pull request evidence.");
  return value;
});
