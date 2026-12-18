import type { ExtensionContextBase } from "@pstdio/sdk/extensions";

import { type ReaderContext, readAcrossHosts } from "./connection";

let active = 0;
const waiting: (() => void)[] = [];

// The owner bounds child processes across commands, including simultaneous ticket queries.
export const limited = async <T>(work: (timeoutMs?: number) => Promise<T>, deadline?: number, onStart?: () => void) => {
  if (active < 8) active++;
  else
    await new Promise<void>((resolve, reject) => {
      if (!deadline) {
        waiting.push(resolve);
        return;
      }
      const ready = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(
        () => {
          waiting.splice(waiting.indexOf(ready), 1);
          reject(new Error("Status read expired."));
        },
        Math.max(0, deadline - Date.now()),
      );
      waiting.push(ready);
    });
  try {
    if (deadline !== undefined) {
      const timeoutMs = deadline - Date.now();
      if (timeoutMs <= 0) throw new Error("Status read expired.");
      onStart?.();
      return await work(timeoutMs);
    }
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
};

export const runGithub = (
  ctx: Pick<ExtensionContextBase, "process">,
  input: Parameters<ExtensionContextBase["process"]["run"]>[0],
  deadline?: number,
  onStart?: () => void,
) => limited((timeoutMs) => ctx.process.run(timeoutMs ? { ...input, timeoutMs } : input), deadline, onStart);

export const githubJson = async <T>(ctx: ReaderContext, command: string[], cwd?: string) => {
  const result = await runGithub(ctx, {
    command: ["gh", ...command],
    cwd,
    timeoutMs: 20000,
    env: { GH_PROMPT_DISABLED: "1" },
  });
  if (result.exitCode !== 0) throw new Error("Cannot read GitHub. Check gh authentication and repository access.");
  return JSON.parse(result.stdout) as T;
};

// Share only in-flight work in this project. A later request always reads GitHub again.
export const evidenceReader = <T>(read: (ctx: ReaderContext, id: string, grant?: string) => Promise<T>) => {
  type Result = { id: string } & (T | { error: string });
  const pending = new Map<string, Promise<Result>>();
  const one = (ctx: ReaderContext, id: string, grant?: string) => {
    const key = JSON.stringify([ctx.projectId, grant, id]);
    const current = pending.get(key);
    if (current) return current;
    const request = read(ctx, id, grant)
      .then((value) => ({ ...value, id }))
      .catch((error: unknown) => ({ id, error: String(error) }))
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
  return async (ctx: ReaderContext, ids: string[]) => {
    if (!Array.isArray(ids) || ids.length > 100) throw new Error("Read at most 100 GitHub resources.");
    const unique = [...new Set(ids)];
    const { github, other } = await readAcrossHosts(
      ctx,
      unique,
      (id) => id,
      (items, grant) => Promise.all(items.map((id) => one(ctx, id, grant))),
    );
    const byId = new Map([...(github ?? []), ...other].map((item) => [item.id, item]));
    return unique.map((id) => byId.get(id) ?? { id, error: "Check GitHub sign-in in extension settings." });
  };
};

// A shared resource URL alone cannot authorize an arbitrary network destination.
export const requireKnownHost = async (ctx: ReaderContext, host: string, deadline?: number) => {
  if (host === "github.com") return;
  const result = await runGithub(
    ctx,
    { command: ["gh", "config", "get", "user", "--host", host], timeoutMs: 5000 },
    deadline,
  );
  if (result.exitCode !== 0 || !result.stdout.trim()) throw new Error("Sign in to this GitHub host with gh first.");
};
