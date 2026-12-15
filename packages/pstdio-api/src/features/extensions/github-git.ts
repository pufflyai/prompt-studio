import { execFile } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import type { InspectGitHub } from "pstdio-api-contracts";
import { requireGitExecutable } from "pstdio-wt";

import { signalProcessTree } from "./process-group";

export class SourceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 413 | 422 | 503 = 422,
    readonly code = "extension_invalid",
    readonly details?: unknown,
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
  "-c",
  "fetch.unpackLimit=1",
];

const timedOut = () => new SourceError("GitHub timed out. Retry or choose a local clone.", 503, "github_timeout");
const unavailable = () =>
  new SourceError(
    "Cannot read the GitHub repository. Check the URL, revision and Git access on the installation host, or choose a local clone.",
    404,
    "github_unavailable",
  );

// Keep fetched objects packed so the same budget covers both fetches, including in-progress packfiles.
const checkPacks = (cwd: string) => {
  const dir = join(cwd, "objects", "pack");
  let bytes = 0;
  for (const name of readdirSync(dir)) {
    bytes += statSync(join(dir, name), { throwIfNoEntry: false })?.size ?? 0;
    if (bytes > 128 * 1024 * 1024) throw tooLarge();
  }
};
const fetchError = async (stream: ReadableStream<Uint8Array>) => {
  let text = "";
  for await (const chunk of stream) {
    text += Buffer.from(chunk).toString();
    if (text.length > 1024 * 1024) throw tooLarge();
  }
  return text;
};
const fetchPack = async (cwd: string, cmd: string[], env: NodeJS.ProcessEnv, signal: AbortSignal, input?: string) => {
  checkPacks(cwd);
  const child = Bun.spawn(cmd, {
    cwd,
    env,
    detached: process.platform !== "win32",
    stdin: input ? Buffer.from(input) : "ignore",
    stdout: "ignore",
    stderr: "pipe",
  });
  const limit = Promise.withResolvers<never>();
  const abort = () => limit.reject(signal.reason?.name === "TimeoutError" ? timedOut() : signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  const timer = setInterval(() => {
    try {
      checkPacks(cwd);
    } catch (error) {
      limit.reject(error);
    }
  }, 25);
  try {
    const [exit, stderr] = await Promise.race([Promise.all([child.exited, fetchError(child.stderr)]), limit.promise]);
    checkPacks(cwd);
    if (exit === 0) return Buffer.alloc(0);
    if (!input && /couldn't find remote ref|not our ref|unadvertised object/i.test(stderr))
      throw new SourceError("Branch, tag or commit not found.", 404, "github_ref");
    throw unavailable();
  } finally {
    clearInterval(timer);
    signal.removeEventListener("abort", abort);
    if (child.exitCode === null) {
      await signalProcessTree(child, "SIGKILL");
      await child.exited;
    }
  }
};
export const gitBytes = async (
  cwd: string,
  signal: AbortSignal,
  args: string[],
  input?: string,
  maxBuffer = 8 * 1024 * 1024,
) => {
  if (signal.aborted && signal.reason?.name === "TimeoutError") throw timedOut();
  signal.throwIfAborted();
  const git = requireGitExecutable();
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key) || /^GIT_(ASKPASS|CONFIG_GLOBAL)$/i.test(key)),
    ),
    LC_ALL: "C",
    GIT_TERMINAL_PROMPT: "0",
    GIT_LITERAL_PATHSPECS: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_NO_LAZY_FETCH: "1",
  };
  if (args[0] === "fetch")
    return fetchPack(
      cwd,
      [git, ...transport, ...args],
      env,
      AbortSignal.any([signal, AbortSignal.timeout(60000)]),
      input,
    );
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      git,
      [...transport, ...args],
      {
        cwd,
        env,
        signal,
        encoding: "buffer",
        maxBuffer,
        timeout: 60000,
      },
      (error, stdout) => {
        if (!error) return resolve(stdout);
        if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return reject(tooLarge());
        reject(error.killed || signal.reason?.name === "TimeoutError" ? timedOut() : unavailable());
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
  } catch (error) {
    if (timeout.aborted) throw timedOut();
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
