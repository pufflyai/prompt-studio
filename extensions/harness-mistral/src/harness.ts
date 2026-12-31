import {
  type HarnessApprovalChannel,
  type HarnessContext,
  type HarnessProvider,
  type HarnessResumeInput,
  type HarnessStartInput,
  l10n,
  reconcileMessageHistory,
} from "@pstdio/sdk/extensions";
import { connect } from "./connection";
import { createTranscript } from "./messages";

const checkId = (id: string) => {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    throw new Error("Provide the full Vibe session UUID.");
};

export const createMistralHarness = (command = ["vibe-acp"]) => {
  const workers = new Map<ReturnType<typeof connect>, string | undefined>();
  const open = (
    ctx: HarnessContext,
    cwd: string,
    onUpdate: ReturnType<typeof createTranscript>["update"],
    input?: HarnessStartInput & { approvals?: HarnessApprovalChannel },
  ) => {
    const worker = connect(
      command,
      cwd,
      {
        ...(ctx.projectId ? { PSTDIO_PROJECT_ID: ctx.projectId } : {}),
        ...(input ? { PSTDIO_SESSION_ID: input.sessionId } : {}),
      },
      ({ update }) => onUpdate(update),
      input?.signal,
      input?.approvals,
    );
    workers.set(worker, ctx.projectId);
    void worker.closed.then(() => workers.delete(worker));
    return worker;
  };
  const run = async (
    ctx: HarnessContext,
    input: (HarnessStartInput | HarnessResumeInput) & { approvals?: HarnessApprovalChannel },
  ) => {
    if (!input.cwd) throw new Error("Open a local folder to use Mistral Vibe.");
    const cwd = input.cwd;
    const resume = "agentSessionId" in input ? input : undefined;
    if (resume) checkId(resume.agentSessionId);
    const live = createTranscript(input.events, resume?.messageOffset ?? 0);
    // Loading a session replays the old transcript before accepting the next turn.
    let streaming = false;
    const worker = open(
      ctx,
      cwd,
      (update) => {
        if (streaming) live.update(update);
      },
      input,
    );
    const { client } = worker;
    const timeout = setTimeout(() => void worker.stop(), 30000);
    try {
      await worker.initialize();
      const params = { cwd, mcpServers: [] };
      const sessionId = resume?.agentSessionId ?? (await client.newSession(params)).sessionId;
      if (resume) await client.loadSession({ ...params, sessionId });
      if (input.model) await client.setSessionConfigOption({ sessionId, configId: "model", value: input.model });
      input.signal?.throwIfAborted();
      streaming = true;
      live.publish({ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text: input.prompt }] });
      const done = client
        .prompt({ sessionId, prompt: [{ type: "text", text: input.prompt }] })
        .then(({ stopReason }) => {
          if (worker.isStopped() || stopReason === "cancelled") return { status: "cancelled" as const };
          if (stopReason === "end_turn") return { status: "completed" as const };
          throw new Error("Vibe stopped before completing the turn.");
        })
        .catch(() => {
          if (worker.isStopped()) return { status: "cancelled" as const };
          live.publish({
            id: crypto.randomUUID(),
            role: "assistant",
            parts: [
              {
                type: "error",
                errorType: "other",
                message: "Vibe could not finish this turn. Check the model, sign-in and local Vibe logs.",
              },
            ],
          });
          return { status: "failed" as const };
        })
        .finally(worker.stop);
      return { agentSessionId: sessionId, done, stop: worker.stop, pid: worker.pid };
    } catch (error) {
      await worker.stop();
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  };
  return {
    id: "mistral",
    label: l10n("harness.mistral", "Mistral Vibe"),
    skills: { dir: ".vibe/skills" },
    capabilities: () => ["Approvals"],
    detect: async (ctx) => {
      try {
        const result = await ctx.process.run({ command: [...command, "--version"], timeoutMs: 5000 });
        if (result.exitCode === 0) return { available: true, version: result.stdout.trim() };
      } catch {}
      return { available: false, reason: "Install Mistral Vibe and put vibe-acp on PATH." };
    },
    start: run,
    resume: run,
    getMessages: async (ctx, input) => {
      if (!input.cwd) throw new Error("Choose the original Vibe working folder.");
      checkId(input.agentSessionId);
      const history = createTranscript();
      const worker = open(ctx, input.cwd, history.update);
      const timer = setTimeout(() => void worker.stop(), 30000);
      try {
        await worker.initialize();
        await worker.client.loadSession({ cwd: input.cwd, sessionId: input.agentSessionId, mcpServers: [] });
        const first = history.messages.findIndex((message) => message.role === "user");
        return first < 0 ? [] : history.messages.slice(first);
      } finally {
        clearTimeout(timer);
        await worker.stop();
      }
    },
    recoverMessages: (_ctx, input) => reconcileMessageHistory(input),
    dispose: async (ctx) => {
      await Promise.all(
        [...workers].filter(([, project]) => project === ctx.projectId).map(([worker]) => worker.stop()),
      );
    },
  } satisfies Omit<HarnessProvider, "ref">;
};
