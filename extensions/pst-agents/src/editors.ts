import type {
  CommandOutcome,
  ControlParam,
  ExtensionContextBase,
  RendererContext,
  ResourceRef,
} from "@pstdio/sdk/extensions";
import { defineCommand, definePage, defineView, l10n, params, workbenchModes } from "@pstdio/sdk/extensions";
import { z } from "zod";
import {
  agentSettingsView,
  agentSettingsPage as richSettingsPage,
  settingsSections,
  settingsTarget,
} from "./agent-ui-views";
import {
  configure,
  identityUpdate,
  memoryApply,
  ownedAgent,
  reconciliationChoices,
  runsReconcile,
  runsRetry,
  selectedAgentId,
} from "./commands";
import { type MemoryOperation, memoryLimit, readMemory } from "./memory";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef, readIdentity, settingsSchema } from "./profiles";
import { type AgentRun, loadRun, loadTask, openRunSession, runKind } from "./runs";
import { StaleRevision } from "./storage";

function commandValue<T>(outcome: CommandOutcome<T>) {
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.value;
}

function presentEditor(ctx: ExtensionContextBase, pageId: string, resource: ResourceRef, revision: string) {
  ctx.navigation.open({
    kind: "dialog",
    page: { kind: "page", id: pageId, extensionId: ctx.extensionId },
    params: { revision },
    resource: { ...resource, metadata: { revision } },
  });
}

const settingsPageId = "agent-configuration";
const identityPageId = "agent-identity";
const memoryPageId = "agent-memory";

const agentParam = params.text({ resolvedFrom: "resource" });
const currentRevision = (renderer: RendererContext) => z.string().parse(renderer.resource?.metadata?.revision);
const resourceId = (renderer: RendererContext) => z.string().parse(renderer.resource?.id);

const settingsView = defineView({
  id: settingsPageId,
  title: l10n("agents.configuration", "Supervisor configuration"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const agent = await ownedAgent(ctx, resourceId(renderer));
      if (agent.configRevision !== currentRevision(renderer)) throw new StaleRevision();
      return {
        params: [{ type: "harness", name: "Harness and model", id: "harness", defaultValue: agent.harness }],
      };
    },
    async onApply(ctx, { renderer, values }) {
      const input = settingsSchema.parse(values);
      const saved = commandValue(
        await ctx.commands.execute(configure.ref, {
          params: { ...input, agentId: resourceId(renderer), expectedRevision: currentRevision(renderer) },
        }),
      );
      presentEditor(ctx, settingsPageId, agentRef(ctx, saved), saved.configRevision);
    },
  },
});

const identityView = defineView({
  id: identityPageId,
  title: l10n("agents.identity", "Instructions"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const agent = await ownedAgent(ctx, resourceId(renderer));
      const { markdown } = await readIdentity(ctx.storage, agent.id, currentRevision(renderer));
      return {
        params: [
          { type: "markdown", id: "identity", name: "Responsibility and working preferences", defaultValue: markdown },
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      const agent = await ownedAgent(ctx, resourceId(renderer));
      const saved = commandValue(
        await ctx.commands.execute(identityUpdate.ref, {
          params: {
            agentId: resourceId(renderer),
            expectedRevision: currentRevision(renderer),
            markdown: z.string().parse(values.identity),
          },
        }),
      );
      presentEditor(ctx, identityPageId, agentRef(ctx, agent), saved.revision);
    },
  },
});

const entryField = (id: string) => `entry:${id}`;
const deletedEntryChoice = (id: string) => `deleted:${id}`;
const newEntry = "newEntry";
const reviewedRevision = "reviewedRevision";

const memoryView = defineView({
  id: memoryPageId,
  title: l10n("agents.memory", "Memory"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const agent = await ownedAgent(ctx, resourceId(renderer));
      const revision = currentRevision(renderer);
      const memory = await readMemory(ctx.storage, agent.id, revision);
      const latest =
        agent.memoryRevision === revision ? undefined : await readMemory(ctx.storage, agent.id, agent.memoryRevision);
      const review: ControlParam[] = latest
        ? [
            {
              type: "markdown",
              id: "latestMemory",
              name: "Latest saved project memory",
              readOnly: true,
              defaultValue: latest.markdown,
            },
            {
              type: "selection",
              id: reviewedRevision,
              name: "Resolve competing edit",
              description: "Review the latest saved memory before applying the changes in your draft.",
              options: [{ id: latest.revision, name: "Apply my drafted changes to this saved revision" }],
              defaultValue: "",
              clearable: true,
            },
          ]
        : [];
      const latestIds = new Set(latest?.entries.map(({ entryId }) => entryId));
      const fields = memory.entries.flatMap(({ entryId, content, provenance }): ControlParam[] => {
        const field: ControlParam = {
          type: "markdown",
          id: entryField(entryId),
          name: "Approved entry",
          description: `Source: ${provenance.map(({ kind }) => kind.replaceAll("-", " ")).join(", ")}. Clear the entry to remove it.`,
          defaultValue: content,
        };
        if (!latest || latestIds.has(entryId)) return [field];
        return [
          field,
          {
            type: "selection",
            id: deletedEntryChoice(entryId),
            name: "Deleted entry",
            description: "The latest saved revision deleted this entry. Choose what to do if you edited its text.",
            options: [
              { id: "restore", name: "Restore with my edited text" },
              { id: "keep-deleted", name: "Keep it deleted" },
            ],
            defaultValue: "",
          },
        ];
      });
      return {
        params: [
          {
            type: "readOnly",
            id: "capacity",
            name: "Saved characters",
            value: `${(latest ?? memory).used} / ${memoryLimit}`,
          },
          ...review,
          ...fields,
          { type: "markdown", id: newEntry, name: "Add an entry", defaultValue: "" },
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      const agentId = resourceId(renderer);
      const openedRevision = currentRevision(renderer);
      const agent = await ownedAgent(ctx, agentId);
      const selected = values[reviewedRevision];
      const expectedRevision = typeof selected === "string" && selected ? selected : openedRevision;
      if (expectedRevision !== agent.memoryRevision) throw new StaleRevision();
      const prior = await readMemory(ctx.storage, agent.id, openedRevision);
      const current =
        openedRevision === expectedRevision ? prior : await readMemory(ctx.storage, agent.id, expectedRevision);
      const currentIds = new Set(current.entries.map(({ entryId }) => entryId));
      const provenance = [{ kind: "user-authored" as const }];
      const operations = prior.entries.flatMap<MemoryOperation>(({ entryId, content }) => {
        const edited = values[entryField(entryId)];
        if (typeof edited !== "string" || edited === content) return [];
        const exists = currentIds.has(entryId);
        if (!edited.trim()) return exists ? [{ kind: "remove", entryId }] : [];
        if (exists) return [{ kind: "replace", entryId, content: edited, provenance }];
        const choice = values[deletedEntryChoice(entryId)];
        if (choice === "keep-deleted") return [];
        if (choice === "restore") return [{ kind: "add", entryId, content: edited, provenance }];
        throw new Error("Choose whether to restore edited entries that were deleted.");
      });
      const added = values[newEntry];
      if (typeof added === "string" && added.trim()) {
        operations.push({ kind: "add", entryId: crypto.randomUUID(), content: added, provenance });
      }
      if (!operations.length && openedRevision === expectedRevision) return;
      const saved = operations.length
        ? commandValue(
            await ctx.commands.execute(memoryApply.ref, { params: { agentId, expectedRevision, operations } }),
          )
        : current;
      presentEditor(ctx, memoryPageId, agentRef(ctx, agent), saved.revision);
    },
  },
});

function runReviewMessage(run: AgentRun, retryable: boolean, receiptUnavailable: boolean) {
  if (run.reason) return run.reason;
  if (run.status !== "uncertain") return run.status;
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

const runView = defineView({
  id: "run-reconciliation",
  title: l10n("agents.runDetails", "Task details"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const saved = await loadRun(ctx.storage, resourceId(renderer));
      if (!saved) throw new Error("Run not found.");
      const { run } = saved;
      await ownedAgent(ctx, run.agentId);
      const task =
        run.triggerKind === "scheduled" && (run.status === "uncertain" || run.status === "refused")
          ? await loadTask(ctx.storage, saved)
          : undefined;
      const scheduled = run.triggerKind === "scheduled";
      const retryable = Boolean(run.admissionKey && (run.triggerKind === "manual" || scheduled));
      const canAbandon = run.submissionStarted === false;
      const legacyDecision = canAbandon ? reconciliationChoices.abandon : reconciliationChoices.adopt;
      const decision = retryable ? { value: "retry", label: "Retry the saved task" } : legacyDecision;
      return {
        readOnly: run.status !== "uncertain" || Boolean(run.admissionKey && !retryable),
        params: [
          {
            id: "admission",
            type: "readOnly",
            name: "Session creation",
            value: runReviewMessage(run, retryable, renderer.resource?.metadata?.receiptUnavailable === true),
          },
          ...(task ? [{ id: "saved-task", type: "readOnly" as const, name: "Saved task", value: task }] : []),
          ...(run.status === "uncertain" && (!run.admissionKey || retryable)
            ? [
                {
                  id: "decision",
                  type: "selection" as const,
                  name: "Resolution",
                  options: [
                    { id: decision.value, name: decision.label },
                    ...(scheduled ? [{ id: "abandon", name: "Stop tracking this wake" }] : []),
                  ],
                  defaultValue: decision.value,
                },
              ]
            : []),
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      if (values.decision === "retry") {
        const run = commandValue(
          await ctx.commands.execute(runsRetry.ref, { params: { runId: resourceId(renderer) } }),
        );
        if (run.sessionId) await openRunSession(ctx, run);
        else throw new Error(run.reason ?? "Admission has not been confirmed. You can retry the saved task.");
        return;
      }
      commandValue(
        await ctx.commands.execute(runsReconcile.ref, {
          params: {
            runId: resourceId(renderer),
            decision: z.enum(["adopt", "abandon"]).parse(values.decision),
          },
        }),
      );
    },
  },
});

const editorPage = (
  id: string,
  view: typeof settingsView | typeof identityView | typeof memoryView | typeof runView,
  resourceKind = agentKind,
) =>
  definePage({
    id,
    title: view.title,
    path: id,
    mode: workbenchModes.project,
    parent: agentsPageReference,
    resource: { kinds: [{ kind: "resource-kind", id: resourceKind }] },
    params: { revision: { type: "string" } },
    main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page" },
    slots: [],
  });

const settingsPage = editorPage(settingsPageId, settingsView);
const identityPage = editorPage(identityPageId, identityView);
const memoryPage = editorPage(memoryPageId, memoryView);
export const runPage = editorPage("run-reconciliation", runView, runKind);

const openEditor = (
  id: string,
  page: typeof settingsPage,
  revisionField: "configRevision" | "identityRevision" | "memoryRevision",
) =>
  defineCommand({
    id,
    title: page.title,
    params: { agentId: agentParam },
    async run(ctx, { agentId }) {
      const agent = await ownedAgent(ctx, selectedAgentId(ctx, agentId));
      presentEditor(ctx, page.id, agentRef(ctx, agent), agent[revisionField]);
    },
  });

export const openConfiguration = openEditor("open-configuration", settingsPage, "configRevision");
export const openSettings = defineCommand({
  id: "open-settings",
  title: richSettingsPage.title,
  params: {
    agentId: agentParam,
    section: params.select({
      options: settingsSections.map(({ id, label }) => ({
        value: id,
        label: label.default ?? id,
        localizedLabel: label,
      })),
    }),
  },
  async run(ctx, { agentId, section }) {
    const agent = await ownedAgent(ctx, selectedAgentId(ctx, agentId));
    const tab = section === "memory" || section === "routines" ? section : "instructions";
    ctx.navigation.open({ ...settingsTarget(agentRef(ctx, agent), tab), region: "side", open: "pin" });
  },
});
export const openIdentity = openEditor("open-identity", identityPage, "identityRevision");
export const openMemory = openEditor("open-memory", memoryPage, "memoryRevision");
export const editorCommands = [openSettings, openConfiguration, openIdentity, openMemory];
export const editorViews = [agentSettingsView, settingsView, identityView, memoryView, runView];
export const editorPages = [richSettingsPage, settingsPage, identityPage, memoryPage, runPage];
