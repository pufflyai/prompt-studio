import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { cloudSlot, writeCloud } from "../cloud-records";
import { workspaceAccountKey } from "../deployed-controller";
import { type Api, connectionApi, PocketCoderError } from "./connection";
import type { JobLimits } from "./job-templates";
import { readSettings, settingsSchema } from "./settings";

export type RunnerBinding = { account: string; limits: JobLimits; preview: boolean };
type Context = Pick<ExtensionContextBase, "storage" | "connections"> & Partial<Pick<ExtensionContextBase, "account">>;

export function usesSignedInRunner(values: Record<string, unknown>) {
  const { settings } = readSettings(values);
  return (
    !settings.templateVersion &&
    !settings.storageBucket &&
    !settings.signerAccount &&
    settings.templateName === settingsSchema.templateName.default &&
    !values.previewBridgePath
  );
}

export class RunnerSignInChangedBeforeDispatch extends PocketCoderError {}

export async function transport(ctx: Context, expected?: string) {
  const account = ctx.account;
  const session = await account?.workspaceSession?.();
  if (!account || !session) throw new Error("Sign in to Cloud to run tests or previews.");
  const key = workspaceAccountKey({ account, session });
  if (!key || (expected && key !== expected))
    throw new Error("Switch back to the Cloud account and deployment that started this run.");
  // New launches stay pinned to the original login. A saved run may resume
  // under a refreshed login for the same deployment and owner.
  const currentSession = async () => {
    const current = await account.workspaceSession();
    if (
      !current ||
      workspaceAccountKey({ account, session: current }) !== key ||
      (!expected && current.generation !== session.generation)
    )
      throw new RunnerSignInChangedBeforeDispatch(
        401,
        "The Cloud sign-in changed. Resume with the original account.",
        undefined,
        "Cloud runner",
      );
    return current;
  };
  const api: Api = async (input) => {
    input.signal?.throwIfAborted();
    const response = await account.workspaceRequest({
      expected: await currentSession(),
      method: input.method,
      path: input.path,
      body: input.body,
      idempotencyKey: input.headers?.["Idempotency-Key"],
    });
    input.signal?.throwIfAborted();
    if (response.status >= 200 && response.status < 300) return response.body as never;
    if (input.path === "/v1/workspaces/jobs") {
      if (response.status === 404) throw new Error("This Cloud deployment does not support project jobs.");
      if (response.status === 403) throw new Error("This Cloud account has no access to the test runner.");
    }
    if (response.status === 409 && input.path.endsWith("/previews/web"))
      throw new Error("The preview is still starting or has expired. Check the workspace status and try again.");
    const error = response.body as { error?: { message?: string; code?: string } } | null;
    throw new PocketCoderError(
      response.status,
      error?.error?.message ?? "Cloud runner request failed.",
      error?.error?.code,
      "Cloud runner",
    );
  };
  return { api, key, manager: session.managerOrigin };
}

export const runnerKey = (runId: string) => `runner:${runId}`;

async function runnerBinding(storage: Context["storage"], runId: string) {
  const slot = await cloudSlot(storage, "settings", runnerKey(runId));
  return slot.row?.value as RunnerBinding | undefined;
}
export async function bindRunner(storage: Context["storage"], runId: string, binding: RunnerBinding) {
  const slot = await cloudSlot(storage, "settings", runnerKey(runId));
  if (!(await writeCloud(slot, binding))) throw new Error("The Cloud runner changed while preparing the run.");
}

export async function recoveryApi(ctx: Context, runId: string) {
  const binding = await runnerBinding(ctx.storage, runId);
  return binding ? (await transport(ctx, binding.account)).api : connectionApi(ctx.connections);
}

async function discover(api: Api, account: string): Promise<RunnerBinding> {
  const { available, preview, limits } = await api<{ available: boolean; preview: boolean; limits: JobLimits }>({
    method: "GET",
    path: "/v1/workspaces/jobs",
  });
  if (!available) throw new Error("Cloud workspace launches are paused.");
  if (
    !limits ||
    ![limits.maxCpu, limits.maxMemoryGiB, limits.maxDiskGiB].every((n) => Number.isSafeInteger(n) && n > 0)
  )
    throw new Error("Missing Cloud workspace resource limits.");
  return { account, limits, preview };
}

export async function runnerConfig(ctx: ExtensionContextBase, runId?: string) {
  const values = await ctx.settings.all();
  const saved = runId ? await runnerBinding(ctx.storage, runId) : undefined;
  if (!saved && (runId || !usesSignedInRunner(values)))
    return { ...readSettings(values), api: connectionApi(ctx.connections), binding: undefined };
  const { api, key } = await transport(ctx, saved?.account);
  const binding = saved ?? (await discover(api, key));
  const { settings } = readSettings(saved ? {} : values);
  return { settings, problems: [], api, binding };
}

export async function activeRunnerApi(ctx: ExtensionContextBase) {
  return usesSignedInRunner(await ctx.settings.all()) ? (await transport(ctx)).api : connectionApi(ctx.connections);
}
