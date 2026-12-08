import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { instanceTransport, projectTarget } from "./instance";
import { runEvents } from "./remote";

type Ctx = ExtensionContextBase;
/**
 * One Hermes turn outside any Prompt Studio session: Prompt Studio is just another way to talk to the
 * project's Hermes, like Slack. `conversation` names the Hermes session, so a thread keeps its context.
 */
export async function askHermes(
  ctx: Ctx,
  input: { conversation: string; message: string; instructions?: string; signal?: AbortSignal },
) {
  const target = await projectTarget(ctx);
  const transport = await instanceTransport(ctx, target);
  const workspace = await ctx.workspaces.getDefault().catch(() => null);
  const root = target === "local" ? workspace?.rootPath : undefined;
  const created = await transport.request("/v1/runs", {
    method: "POST",
    signal: input.signal,
    body: {
      input: input.message,
      session_id: `pstdio-${ctx.projectId}-${input.conversation}`,
      instructions: [input.instructions, root && `The project is checked out at ${root}. Run terminal commands there.`]
        .filter(Boolean)
        .join("\n"),
    },
  });
  const runId = (created.body as { run_id?: string } | undefined)?.run_id;
  if (created.status >= 300 || !runId) throw new Error(`Hermes did not start a run (HTTP ${created.status}).`);
  const controller = new AbortController();
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(15 * 60_000),
    ...(input.signal ? [input.signal] : []),
  ]);
  try {
    return await collectAnswer(transport, runId, signal);
  } catch (error) {
    await transport.request(`/v1/runs/${encodeURIComponent(runId)}/stop`, { method: "POST" }).catch(() => undefined);
    throw error;
  } finally {
    controller.abort();
  }
}

async function collectAnswer(
  transport: Awaited<ReturnType<typeof instanceTransport>>,
  runId: string,
  signal: AbortSignal,
) {
  let text = "";
  for await (const { name, data } of runEvents(transport, runId, signal)) {
    const type = (data.event as string | undefined) ?? name;
    if (type === "message.delta" && typeof data.delta === "string") text += data.delta;
    if (type === "run.completed") return (typeof data.output === "string" && data.output) || text;
    if (type === "run.failed" || type === "run.interrupted")
      throw new Error(String(data.error ?? "Hermes could not answer."));
    if (type === "run.cancelled") throw new Error("The Hermes run was stopped.");
  }
  throw new Error("Hermes disconnected before completing the run.");
}
