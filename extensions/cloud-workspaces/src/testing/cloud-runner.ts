import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { workspaceAccountKey } from "../deployed-controller";
import type { TemplateRef } from "./branch-templates";
import { type Api, connectionApi, PocketCoderError } from "./connection";
import { readSettings, settingsSchema } from "./settings";

type Templates = { tests: TemplateRef; preview: TemplateRef };
export type RunnerBinding = Templates & { account: string };
type Context = Pick<ExtensionContextBase, "storage" | "connections"> & Partial<Pick<ExtensionContextBase, "account">>;

export function usesSignedInRunner(values: Record<string, unknown>) {
  const { settings, kitoWorkflow } = readSettings(values);
  return (
    !kitoWorkflow &&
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
      path: "/v1/workspaces/runner" + input.path.slice(3),
      body: input.body,
      idempotencyKey: input.headers?.["Idempotency-Key"],
    });
    input.signal?.throwIfAborted();
    if (response.status >= 200 && response.status < 300) return response.body as never;
    if (input.path === "/v1/status") {
      if (response.status === 404)
        throw new Error(
          "This Cloud deployment does not offer a test runner. Ask the operator to enable signed-in tests.",
        );
      if (response.status === 403) throw new Error("This Cloud account has no access to the test runner.");
    }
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
  const { available, tests, preview } = await api<Templates & { available: boolean }>({
    method: "GET",
    path: "/v1/status",
  });
  if (!available) throw new Error("Cloud test runner launches are paused.");
  if (
    tests?.name !== "remote-tests-branch" ||
    !tests.version ||
    preview?.name !== "prompt-studio-preview-branch" ||
    !preview.version
  )
    throw new Error("The Cloud test runner is missing its approved templates.");
  return { account, tests, preview };
}

export async function runnerConfig(ctx: ExtensionContextBase, runId?: string) {
  const values = await ctx.settings.all();
  const saved = runId ? await ctx.storage.get<RunnerBinding>(runnerKey(runId)) : undefined;
  if (!saved && (runId || !usesSignedInRunner(values)))
    return { ...readSettings(values), api: connectionApi(ctx.connections), binding: undefined };
  const { api, key } = await transport(ctx, saved?.account);
  const binding = saved ?? (await discover(api, key));
  const config = readSettings({
    ...(saved ? {} : values),
    templateName: binding.tests.name,
    templateVersion: binding.tests.version,
    kitoWorkflow: true,
  });
  return { ...config, api, binding };
}

export async function activeRunnerApi(ctx: ExtensionContextBase) {
  return usesSignedInRunner(await ctx.settings.all()) ? (await transport(ctx)).api : connectionApi(ctx.connections);
}
