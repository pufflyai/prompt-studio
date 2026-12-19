import type { CommandNotice, CommandOutcome } from "@pstdio/sdk/extensions";
import { validatedCommandOutcomeSchema } from "pstdio-api-contracts";
import { serializeError } from "./internals";
import type { CommandRunnerHostDeps, HostCommandRunnerEnvironment } from "./types";

export const anonymousInvocation = (authority: HostCommandRunnerEnvironment["invocationAuthority"]) =>
  authority?.subject ? { ...authority, subject: null } : authority;

export const withoutInvocationSubject = (env: HostCommandRunnerEnvironment) => ({
  ...env,
  invocationAuthority: anonymousInvocation(env.invocationAuthority),
});

export const collectNotices = (env: HostCommandRunnerEnvironment, notices: CommandNotice[]) => ({
  ...env,
  notify: {
    ...env.notify,
    toast: async (notice: CommandNotice) => {
      notices.push(notice);
      await env.notify.toast(notice);
    },
  },
});

export const withNotices = <TOutcome extends CommandOutcome>(outcome: TOutcome, notices: CommandNotice[]) => {
  const result = notices.length > 0 ? { ...outcome, notices: [...(outcome.notices ?? []), ...notices] } : outcome;
  validatedCommandOutcomeSchema.parse(result);
  return result;
};

export const createEnvironmentCache = (
  deps: CommandRunnerHostDeps,
  projectId: string,
  notices: CommandNotice[],
  workspace?: { workspaceDir?: string; workspaceId?: string; withoutInvocationSubject?: boolean },
) => {
  const environments = new Map<string, HostCommandRunnerEnvironment>();

  return async (owner: { extensionId: string; name: string }) => {
    const key = `${owner.extensionId}\0${owner.name}`;
    const existing = environments.get(key);
    if (existing) return existing;

    const built = await deps.buildEnvironment({
      projectId,
      extensionId: owner.extensionId,
      name: owner.name,
      workspaceDir: workspace?.workspaceDir,
      workspaceId: workspace?.workspaceId,
    });
    const env = collectNotices(workspace?.withoutInvocationSubject ? withoutInvocationSubject(built) : built, notices);
    environments.set(key, env);
    return env;
  };
};

export const environmentFailedOutcome = <TResult = unknown>(err: unknown): CommandOutcome<TResult> => ({
  ok: false,
  status: "error",
  code: "environment_failed",
  reason: `Failed to build extension environment: ${err instanceof Error ? err.message : String(err)}`,
  error: serializeError(err),
});
