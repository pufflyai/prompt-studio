import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import type { InspectGitHub } from "pstdio-api-contracts";
import { requireGitExecutable } from "pstdio-wt";

export class SourceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 413 | 422 | 503 = 422,
    readonly code = "extension_invalid",
  ) {
    super(message);
  }
}

const transport = [
  "-c",
  "protocol.allow=never",
  "-c",
  "protocol.https.allow=always",
  "-c",
  "http.followRedirects=false",
  "-c",
  `core.hooksPath=${devNull}`,
  "-c",
  "fetch.recurseSubmodules=false",
  // The initial shallow branch has trees but no blobs. Advertising it as a complete
  // common ancestor can cause Git to omit the explicitly requested package blobs.
  "-c",
  "fetch.negotiationAlgorithm=noop",
  "-c",
  "maintenance.auto=false",
];
export const gitBytes = (
  cwd: string,
  signal: AbortSignal,
  args: string[],
  input?: string,
  maxBuffer = 8 * 1024 * 1024,
) => {
  signal.throwIfAborted();
  const git = requireGitExecutable();
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("GIT_")));
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      git,
      [...transport, ...args],
      {
        cwd,
        env: { ...env, GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1", GIT_NO_REPLACE_OBJECTS: "1" },
        signal,
        encoding: "buffer",
        maxBuffer,
        timeout: 60000,
      },
      (error, stdout) => {
        if (!error) return resolve(stdout);
        if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return reject(tooLarge());
        reject(
          new SourceError(
            "Cannot read the GitHub repository. Check the URL, revision and Git access on the installation host, or choose a local clone.",
            404,
            "github_unavailable",
          ),
        );
      },
    );
    // A Git process that exits early closes stdin. Its callback supplies the sanitized error.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
};
export const tooLarge = () =>
  new SourceError(
    "Repository search limit reached. Specify the extension folder or choose a local clone.",
    413,
    "github_limit",
  );

const resolveRef = async (run: (...args: string[]) => Promise<string>, ref?: InspectGitHub["ref"]) => {
  if (!ref) return "HEAD";
  const { kind, value } = ref;
  if (kind === "commit" || (kind === "auto" && /^[a-f0-9]{40}$/i.test(value))) return value;
  const branch = `refs/heads/${value}`;
  const tag = `refs/tags/${value}`;
  if (kind !== "auto") return kind === "tag" ? tag : branch;
  const matches = (await run("ls-remote", "--refs", "origin", branch, tag))
    .split("\n")
    .map((line) => line.split("\t")[1])
    .filter((x) => x === branch || x === tag);
  if (matches.length > 1)
    throw new SourceError("Both a tag and branch match. Choose Branch or Tag.", 409, "ambiguous_ref");
  if (!matches[0]) throw new SourceError("Branch or tag not found.", 404, "github_ref");
  return matches[0];
};

// Use a private bare repository. No checkout, filters, submodules or repository scripts.
export const withGitHubTree = async <T>(
  input: InspectGitHub,
  outer: AbortSignal | undefined,
  read: (dir: string, commit: string, signal: AbortSignal) => Promise<T>,
) => {
  const timeout = AbortSignal.timeout(90000);
  const signal = outer ? AbortSignal.any([timeout, outer]) : timeout;
  const dir = await mkdtemp(join(tmpdir(), "pstdio-github-"));
  const run = async (...args: string[]) => (await gitBytes(dir, signal, args)).toString().trim();
  try {
    await run("init", "--bare", "--template=", ".");
    await run("remote", "add", "--", "origin", input.url);
    // Inspect the effective URL before any network operation, including lazy object fetches.
    if ((await run("remote", "get-url", "--all", "origin")) !== input.url)
      throw new SourceError("Git URL rewrites are unsupported. Choose a local clone.", 400, "github_rewrite");
    const selector = await resolveRef(run, input.ref);
    await run("fetch", "--depth=1", "--filter=blob:none", "--no-tags", "--", "origin", selector);
    const commit = await run("rev-parse", "FETCH_HEAD^{commit}");
    if (!/^[a-f0-9]{40}$/.test(commit) || (/^[a-f0-9]{40}$/i.test(selector) && commit !== selector.toLowerCase()))
      throw new SourceError("The reviewed revision is unavailable. Inspect again.", 409, "github_changed");
    return await read(dir, commit, signal);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
