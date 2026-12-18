export interface GithubIdentity {
  id: string;
  host: string;
  repository: string;
  number: number;
}

const parse = (url: string, path: "pull" | "actions/runs") => {
  try {
    const value = new URL(url);
    const match =
      path === "pull"
        ? /^\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:\/.*)?$/.exec(value.pathname)
        : /^\/([^/]+)\/([^/]+)\/actions\/runs\/(\d+)(?:\/(?:job\/\d+|attempts\/\d+)?)?$/.exec(value.pathname);
    const host = value.hostname;
    const secure = value.protocol === "https:" || (value.protocol === "http:" && host === "github.com");
    if (
      !secure ||
      value.username ||
      value.password ||
      value.port ||
      !/^[a-z0-9][a-z0-9.-]*$/.test(host) ||
      !match ||
      !/^[a-z0-9][a-z0-9-]*$/i.test(match[1]!) ||
      !/^[a-z0-9._-]+$/i.test(match[2]!)
    )
      return null;
    const repository = `${match[1]}/${match[2]}`.toLowerCase();
    const number = Number(match[3]);
    // GitHub GraphQL accepts signed Ints for PR numbers. REST run IDs can be larger.
    if (!Number.isSafeInteger(number) || number < 1 || (path === "pull" && number > 2147483647)) return null;
    return { id: `https://${host}/${repository}/${path}/${number}`, host, repository, number };
  } catch {
    return null;
  }
};

export const parsePullRequest = (url: string) => parse(url, "pull");
export const parseRun = (url: string) => parse(url, "actions/runs");

const repositoryLabel = ({ host, repository }: GithubIdentity) =>
  host === "github.com" ? repository : `${host}/${repository}`;
export const pullRequestLabel = (pr: GithubIdentity, status?: string) =>
  [`#${pr.number}`, status, repositoryLabel(pr)].filter(Boolean).join(" · ");
export const pullRequestResource = (pr: GithubIdentity, projectId: string) => ({
  type: "pull-request",
  id: pr.id,
  extensionId: "pstdio.github",
  projectId,
  metadata: { host: pr.host, repository: pr.repository, number: pr.number },
  label: pullRequestLabel(pr),
  icon: "git-pull-request",
});
export const runResource = (run: GithubIdentity, projectId: string) => ({
  type: "ci-run",
  id: run.id,
  extensionId: "pstdio.github",
  projectId,
  metadata: { host: run.host, repository: run.repository, runId: run.number },
  label: `CI ${run.number} · ${repositoryLabel(run)}`,
  icon: "workflow",
});
