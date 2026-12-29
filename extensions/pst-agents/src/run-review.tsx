import { defineView, l10n, type RendererContext } from "@pstdio/sdk/extensions";
import { Controls } from "@pstdio/sdk/extensions/components";
import { z } from "zod";
import { ownedAgent, reconciliationChoices, runsReconcile, runsRetry } from "./commands";
import { type AgentRun, loadRun, loadTask, openRunSession } from "./runs";

const resourceId = (renderer: RendererContext) => z.string().parse(renderer.resource?.id);

function runReviewMessage(run: AgentRun, retryable: boolean, receiptUnavailable: boolean) {
  if (run.reason) return run.reason;
  if (run.status !== "uncertain") return run.status;
  if (run.triggerKind === "scheduled" && !retryable) {
    return "Check Sessions, then choose Stop tracking this wake to let Supervisor take new work.";
  }
  if (receiptUnavailable)
    return "Prompt Studio could not check the session receipt. Review the saved task before retrying.";
  if (run.triggerKind === "scheduled" && run.submissionStarted) {
    return "Retry to check for a session receipt. If you have checked Sessions, you can stop tracking this wake.";
  }
  if (retryable) return "Retry the saved task to recover an accepted request or safely submit it again.";
  return run.submissionStarted === false
    ? "This wake was saved before it reached the session service."
    : "Prompt Studio could not confirm submission. Link the matching session when it appears.";
}

function runReviewOptions(run: AgentRun, taskUnavailable: boolean) {
  const retry = { id: "retry", name: "Retry the saved task" };
  if (run.status !== "uncertain") return [];
  if (run.triggerKind === "scheduled") {
    const abandon = { id: "abandon", name: "Stop tracking this wake" };
    if (!taskUnavailable) return [retry, abandon];
    if (run.submissionStarted) return [{ ...retry, name: "Look up the accepted session" }, abandon];
    return [abandon];
  }
  if (run.admissionKey) return run.triggerKind === "manual" ? [retry] : [];
  const choice = run.submissionStarted === false ? reconciliationChoices.abandon : reconciliationChoices.adopt;
  return [{ id: choice.value, name: choice.label }];
}

export const runView = defineView({
  id: "run-reconciliation",
  title: l10n("agents.runDetails", "Task details"),
  body: {
    kind: "composed",
    render: () => (
      <Controls
        query={async (ctx, { renderer }) => {
          const saved = await loadRun(ctx.storage, resourceId(renderer));
          if (!saved) throw new Error("Run not found.");
          const { run } = saved;
          await ownedAgent(ctx, run.agentId);
          const showTask = run.triggerKind === "scheduled" && (run.status === "uncertain" || run.status === "refused");
          const task = showTask ? await loadTask(ctx.storage, saved).catch(() => undefined) : undefined;
          const options = runReviewOptions(run, showTask && task === undefined);
          const defaultOption = options[0];
          return {
            readOnly: !defaultOption,
            params: [
              {
                id: "admission",
                type: "readOnly",
                name: "Session creation",
                value: runReviewMessage(
                  run,
                  defaultOption?.id === "retry",
                  renderer.resource?.metadata?.receiptUnavailable === true,
                ),
              },
              ...(showTask
                ? [
                    {
                      id: "saved-task",
                      type: "readOnly" as const,
                      name: "Saved task",
                      value: task ?? "Prompt Studio could not verify the saved task.",
                    },
                  ]
                : []),
              ...(defaultOption
                ? [
                    {
                      id: "decision",
                      type: "selection" as const,
                      name: "Resolution",
                      options,
                      defaultValue: defaultOption.id,
                    },
                  ]
                : []),
            ],
          };
        }}
        onApply={async (ctx, { renderer, values }) => {
          const runId = resourceId(renderer);
          if (values.decision === "retry") {
            const outcome = await ctx.commands.execute(runsRetry.ref, { params: { runId } });
            if (!outcome.ok) throw new Error(outcome.reason);
            const run = outcome.value;
            if (run.sessionId) await openRunSession(ctx, run);
            else throw new Error(run.reason ?? "Admission has not been confirmed. You can retry the saved task.");
            return;
          }
          const outcome = await ctx.commands.execute(runsReconcile.ref, {
            params: { runId, decision: z.enum(["adopt", "abandon"]).parse(values.decision) },
          });
          if (!outcome.ok) throw new Error(outcome.reason);
        }}
      />
    ),
  },
});
