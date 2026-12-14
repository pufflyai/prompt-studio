import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { runCommand } from "../../extensions/cloud-workspaces/runtime/command";
import { installSource } from "../../extensions/cloud-workspaces/runtime/source";

type Job = {
  runId: string;
  source: { url: string; sha256: string };
  log: { url: string };
  result: { url: string };
  ready?: { url: string };
  command: string;
  timeoutSeconds: number;
};

async function upload(url: string, body: BodyInit) {
  const response = await fetch(url, { method: "PUT", body, redirect: "error", signal: AbortSignal.timeout(60000) });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`Upload failed with HTTP ${response.status}`);
}

async function reportReady(url: string, port: number, signal: AbortSignal) {
  while (!signal.aborted) {
    const socket = await Bun.connect({
      hostname: "127.0.0.1",
      port,
      socket: { data() {}, error() {}, connectError() {} },
    }).catch(() => null);
    if (socket) {
      socket.end();
      try {
        await upload(url, "ready");
        console.log("Preview ready");
        return;
      } catch {
        /* Retry while the server is alive. */
      }
    }
    await Bun.sleep(1000);
  }
}

export async function runJob(job: Job, root: string) {
  const started = Date.now();
  const repo = join(root, "repo"),
    logPath = join(root, "output.log");
  const tmp = join(root, "tmp");
  await mkdir(tmp, { recursive: true });
  let exitCode: number | null = null;
  let timedOut = false;
  let error: string | undefined;
  try {
    await installSource(job.source.url, job.source.sha256, repo, AbortSignal.timeout(15 * 60_000));
    const monitor = new AbortController();
    if (job.ready) void reportReady(job.ready.url, Number(process.env.PORT), monitor.signal);
    const outcome = await runCommand({
      command: job.command,
      cwd: repo,
      logPath,
      timeoutSeconds: job.timeoutSeconds,
      signal: new AbortController().signal,
      // The checkout never inherits supervisor inputs, transfer URLs or operator credentials.
      env: {
        PATH: process.env.PATH,
        HOME: root,
        TMPDIR: tmp,
        CI: "1",
        PORT: process.env.PORT,
        WORKSPACE_PREVIEW_ORIGIN: process.env.WORKSPACE_PREVIEW_ORIGIN,
      },
      onOutput(_tail, chunk) {
        if (import.meta.main) process.stdout.write(chunk);
      },
    }).finally(() => monitor.abort());
    exitCode = outcome.exitCode;
    timedOut = outcome.timedOut;
  } catch (cause) {
    error =
      cause instanceof Error && cause.message.startsWith("Source digest")
        ? "Source digest mismatch"
        : "Could not install source or run command";
    await Bun.write(logPath, error);
  }
  try {
    await upload(job.log.url, Bun.file(logPath));
  } catch {
    error = "Could not upload the workspace log";
  }
  const result = {
    runId: job.runId,
    exitCode,
    timedOut,
    durationMs: Date.now() - started,
    ...(error ? { error } : {}),
  };
  await upload(job.result.url, JSON.stringify(result));
  return result;
}

if (import.meta.main) {
  const job = JSON.parse(process.env.POCKETCODER_LAUNCH_INPUT ?? "null") as Job | null;
  delete process.env.POCKETCODER_LAUNCH_INPUT;
  if (!job) throw new Error("Launch this workspace from the project test or preview command");
  console.log("Installing project source");
  const result = await runJob(job, "/workspace").catch(() => {
    throw new Error("Could not publish the workspace result");
  });
  console.log(JSON.stringify(result));
  process.exitCode = result.error || result.timedOut ? 1 : (result.exitCode ?? 1);
}
