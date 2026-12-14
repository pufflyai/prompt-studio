import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { workspaceAccountKey } from "../deployed-controller";
import { type Api, connectionApi, PocketCoderError } from "./connection";
import type { JobTemplate } from "./project-job";
import { readSettings, settingsSchema } from "./settings";

export type RunnerBinding = { account: string; templates: JobTemplate[] };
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

async function transport(ctx: Context, expected?: string) {
  const account = ctx.account;
  const session = await account?.workspaceSession?.();
  if (!account || !session) throw new Error("Sign in to Cloud to use the test runner.");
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
      if (response.status === 404)
        throw new Error(
          "This Cloud deployment does not offer a test runner. Ask the operator to enable signed-in tests.",
        );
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
  return { api, key };
}

export const runnerKey = (runId: string) => `runner:${runId}`;

export async function recoveryApi(ctx: Context, runId: string) {
  const binding = await ctx.storage.get<RunnerBinding>(runnerKey(runId));
  return binding ? (await transport(ctx, binding.account)).api : connectionApi(ctx.connections);
}

async function discover(api: Api, account: string): Promise<RunnerBinding> {
  const { available, templates } = await api<{ available: boolean; templates: JobTemplate[] }>({
    method: "GET",
    path: "/v1/workspaces/jobs",
  });
  if (!available) throw new Error("Cloud workspace launches are paused.");
  if (!templates?.some((t) => t.kind === "tests") || !templates.some((t) => t.kind === "preview"))
    throw new Error("Configure test and preview templates in Cloud.");
  return { account, templates };
}

export async function runnerConfig(ctx: ExtensionContextBase, runId?: string) {
  const values = await ctx.settings.all();
  const saved = runId ? await ctx.storage.get<RunnerBinding>(runnerKey(runId)) : undefined;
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
