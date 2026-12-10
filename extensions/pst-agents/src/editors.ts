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
  configure,
  identityUpdate,
  localWorkspaces,
  memoryApply,
  ownedAgent,
  runsReconcile,
  selectedAgentId,
} from "./commands";
import { memoryLimit, readMemory } from "./memory";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef, readIdentity, settingsSchema } from "./profiles";
import { readRun, runKind } from "./runs";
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

const settingsPageId = "agent-settings";
const identityPageId = "agent-identity";
const memoryPageId = "agent-memory";

const agentParam = params.text({ resolvedFrom: "resource" });
const currentRevision = (renderer: RendererContext) => z.string().parse(renderer.resource?.metadata?.revision);
const resourceId = (renderer: RendererContext) => z.string().parse(renderer.resource?.id);

const settingsView = defineView({
  id: settingsPageId,
  title: l10n("agents.settings", "Agent settings"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const agent = await ownedAgent(ctx, resourceId(renderer));
      if (agent.configRevision !== currentRevision(renderer)) throw new StaleRevision();
      const workspaces = await localWorkspaces(ctx);
      if (!workspaces.some(({ id }) => id === agent.workspaceId)) {
        const current = await ctx.workspaces.get(agent.workspaceId);
        workspaces.push({ id: agent.workspaceId, label: current?.name ?? "Workspace unavailable" });
      }
      return {
        params: [
          { type: "text", name: "Name", id: "name", singleLine: true, defaultValue: agent.name },
          { type: "harness", name: "Harness and model", id: "harness", defaultValue: agent.harness },
          {
            type: "selection",
            name: "Workspace",
            description: "Choose from recent workspaces or enter a workspace ID or shorthand.",
            id: "workspaceId",
            options: workspaces.map(({ id, label }) => ({ id, name: label })),
            defaultValue: agent.workspaceId,
            allowCustomValues: true,
            searchable: true,
          },
        ],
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
  title: l10n("agents.identity", "Identity (SOUL.md)"),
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
const newEntry = "newEntry";
const reviewedRevision = "reviewedRevision";

const memoryView = defineView({
  id: memoryPageId,
  title: l10n("agents.memory", "Project memory (MEMORY.md)"),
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
      const fields: ControlParam[] = memory.entries.map(({ entryId, content, provenance }) => ({
        type: "markdown",
        id: entryField(entryId),
        name: "Approved entry",
        description: `Source: ${provenance.map(({ kind }) => kind.replaceAll("-", " ")).join(", ")}. Clear the entry to remove it.`,
        defaultValue: content,
      }));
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
      const provenance = [{ kind: "user-authored" }];
      const operations = prior.entries.flatMap(({ entryId, content }) => {
        const edited = values[entryField(entryId)];
        if (typeof edited !== "string" || edited === content) return [];
        return [
          edited.trim() ? { kind: "replace", entryId, content: edited, provenance } : { kind: "remove", entryId },
        ];
      });
      const added = values[newEntry];
      if (typeof added === "string" && added.trim()) {
        operations.push({ kind: "add", entryId: crypto.randomUUID(), content: added, provenance });
      }
      if (!operations.length) return;
      const saved = commandValue(
        await ctx.commands.execute(memoryApply.ref, { params: { agentId, expectedRevision, operations } }),
      );
      presentEditor(ctx, memoryPageId, agentRef(ctx, agent), saved.revision);
    },
  },
});

const runView = defineView({
  id: "run-reconciliation",
  title: l10n("agents.runDetails", "Run details"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const run = await readRun(ctx.storage, resourceId(renderer));
      await ownedAgent(ctx, run.agentId);
      return {
        readOnly: run.status !== "uncertain",
        params: [
          {
            id: "admission",
            type: "readOnly",
            name: "Session creation",
            value:
              run.reason ??
              (run.status === "uncertain"
                ? "Prompt Studio could not confirm whether it created a session."
                : run.status),
          },
          ...(run.status === "uncertain"
            ? [
                {
                  id: "decision",
                  type: "selection" as const,
                  name: "Resolution",
                  options: [
                    { id: "adopt", name: "Link the matching session" },
                    { id: "abandon", name: "Abandon this wake after checking Sessions" },
                  ],
                  defaultValue: "adopt",
                },
              ]
            : []),
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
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

export const openSettings = openEditor("open-settings", settingsPage, "configRevision");
export const openIdentity = openEditor("open-identity", identityPage, "identityRevision");
export const openMemory = openEditor("open-memory", memoryPage, "memoryRevision");
export const editorCommands = [openSettings, openIdentity, openMemory];
export const editorViews = [settingsView, identityView, memoryView, runView];
export const editorPages = [settingsPage, identityPage, memoryPage, runPage];
