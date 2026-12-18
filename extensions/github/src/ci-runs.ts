import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { runsChanged } from "./events";
import { gitHubApi } from "./github-api";
import { evidenceReader, githubJson, requireKnownHost } from "./github-process";
import { type GithubIdentity, parseRun, runResource } from "./identity";

interface RunEvidence {
  databaseId: number;
  url: string;
  workflowName: string;
  displayTitle: string;
  attempt: number;
  headSha: string;
  headBranch: string;
  event: string;
  status: string;
  conclusion: string;
  jobs: { name: string; status: string; conclusion: string; steps?: { name: string; conclusion: string }[] }[];
}

export const importRun = async (ctx: Pick<ExtensionContextBase, "storage" | "events" | "projectId">, url: string) => {
  const run = parseRun(url);
  if (!run) throw new Error("Use a GitHub Actions run or job URL.");
  const created = await ctx.storage.collection<GithubIdentity>("ci-runs").createIfAbsent(run.id, run);
  if (created) await ctx.events.emit(runsChanged, { id: run.id });
  return runResource(run, ctx.projectId);
};

export const readRuns = evidenceReader(async (ctx, id, grant) => {
  const run = parseRun(id);
  if (!run || run.id !== id) throw new Error("Invalid CI run identity.");
  await requireKnownHost(ctx, run.host);
  const value =
    grant && run.host === "github.com"
      ? await gitHubApi(ctx, grant).run(run)
      : await githubJson<RunEvidence>(ctx, [
          "run",
          "view",
          String(run.number),
          "--repo",
          `${run.host}/${run.repository}`,
          "--json",
          "url,databaseId,workflowName,displayTitle,attempt,headSha,headBranch,event,status,conclusion,jobs",
        ]);
  if (
    parseRun(value.url)?.id !== id ||
    value.databaseId !== run.number ||
    !value.headSha ||
    !value.status ||
    !Array.isArray(value.jobs)
  )
    throw new Error("GitHub returned incomplete or mismatched run evidence.");
  return value;
});
