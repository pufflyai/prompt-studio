import type { ExtensionContextBase } from "@pstdio/sdk/extensions";

let active = 0;
const waiting: (() => void)[] = [];

// The owner bounds child processes across commands, including simultaneous ticket queries.
export const runGithub = async (
  ctx: Pick<ExtensionContextBase, "process">,
  input: Parameters<ExtensionContextBase["process"]["run"]>[0],
  deadline?: number,
  onStart?: () => void,
) => {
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
      return await ctx.process.run({ ...input, timeoutMs });
    }
    return await ctx.process.run(input);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
};

type ReaderContext = Pick<ExtensionContextBase, "process" | "projectId">;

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
export const evidenceReader = <T>(read: (ctx: ReaderContext, id: string) => Promise<T>) => {
  type Result = { id: string } & (T | { error: string });
  const pending = new Map<string, Promise<Result>>();
  const one = (ctx: ReaderContext, id: string) => {
    const key = `${ctx.projectId}:${id}`;
    const current = pending.get(key);
    if (current) return current;
    const request = read(ctx, id)
      .then((value) => ({ ...value, id }))
      .catch((error: unknown) => ({ id, error: String(error) }))
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
  return async (ctx: ReaderContext, ids: string[]) => {
    if (!Array.isArray(ids) || ids.length > 100) throw new Error("Read at most 100 GitHub resources.");
    return Promise.all([...new Set(ids)].map((id) => one(ctx, id)));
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
