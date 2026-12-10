import type { CommandOutcome, ControlParam, RendererContext } from "@pstdio/sdk/extensions";
import { defineCommand, definePage, defineView, l10n, params, workbenchModes } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { configure, identityUpdate, localWorkspaces, memoryApply, ownedAgent, runsReconcile } from "./commands";
import { memoryLimit, readMemory } from "./memory";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef, readIdentity, settingsSchema } from "./profiles";
import { readRun, runKind } from "./runs";
import { StaleRevision } from "./storage";

function assertCommand(outcome: CommandOutcome) {
  if (!outcome.ok) throw new Error(outcome.reason);
}

const agentParam = params.text({ required: true, resolvedFrom: "resource" });
const currentRevision = (renderer: RendererContext) => z.string().parse(renderer.resource?.metadata?.revision);
const resourceId = (renderer: RendererContext) => z.string().parse(renderer.resource?.id);

const settingsView = defineView({
  id: "agent-settings",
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
            id: "workspaceId",
            options: workspaces.map(({ id, label }) => ({ id, name: label })),
            defaultValue: agent.workspaceId,
            searchable: true,
          },
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      const input = settingsSchema.parse(values);
      assertCommand(
        await ctx.commands.execute(configure.ref, {
          params: { ...input, agentId: resourceId(renderer), expectedRevision: currentRevision(renderer) },
        }),
      );
    },
  },
});

const identityView = defineView({
  id: "agent-identity",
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
      assertCommand(
        await ctx.commands.execute(identityUpdate.ref, {
          params: {
            agentId: resourceId(renderer),
            expectedRevision: currentRevision(renderer),
            markdown: z.string().parse(values.identity),
          },
        }),
      );
    },
  },
});

const entryField = (id: string) => `entry:${id}`;
const newEntry = "newEntry";

const memoryView = defineView({
  id: "agent-memory",
  title: l10n("agents.memory", "Project memory (MEMORY.md)"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const agent = await ownedAgent(ctx, resourceId(renderer));
      const memory = await readMemory(ctx.storage, agent.id, currentRevision(renderer));
      const fields: ControlParam[] = memory.entries.map(({ entryId, content, provenance }) => ({
        type: "markdown",
        id: entryField(entryId),
        name: "Approved entry",
        description: `Source: ${provenance.map(({ kind }) => kind.replaceAll("-", " ")).join(", ")}. Clear the entry to remove it.`,
        defaultValue: content,
      }));
      return {
        params: [
          { type: "readOnly", id: "capacity", name: "Saved characters", value: `${memory.used} / ${memoryLimit}` },
          ...fields,
          { type: "markdown", id: newEntry, name: "Add an entry", defaultValue: "" },
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      const agentId = resourceId(renderer);
      const expectedRevision = currentRevision(renderer);
      const agent = await ownedAgent(ctx, agentId);
      const prior = await readMemory(ctx.storage, agent.id, expectedRevision);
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
      assertCommand(await ctx.commands.execute(memoryApply.ref, { params: { agentId, expectedRevision, operations } }));
    },
  },
});

const runView = defineView({
  id: "run-reconciliation",
  title: l10n("agents.runsReconcile", "Resolve uncertain run"),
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
              run.status === "uncertain" ? "Prompt Studio could not confirm whether it created a session." : run.status,
          },
          {
            id: "decision",
            type: "selection",
            name: "Resolution",
            options: [
              { id: "adopt", name: "Link the matching session" },
              { id: "abandon", name: "Abandon this wake after checking Sessions" },
            ],
            defaultValue: "adopt",
          },
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      assertCommand(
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
    main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page" },
    slots: [],
  });

const settingsPage = editorPage("agent-settings", settingsView);
const identityPage = editorPage("agent-identity", identityView);
const memoryPage = editorPage("agent-memory", memoryView);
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
      const agent = await ownedAgent(ctx, agentId);
      ctx.navigation.open({
        kind: "dialog",
        page: page.ref,
        resource: { ...agentRef(ctx, agent), metadata: { revision: agent[revisionField] } },
      });
    },
  });

export const openSettings = openEditor("open-settings", settingsPage, "configRevision");
export const openIdentity = openEditor("open-identity", identityPage, "identityRevision");
export const openMemory = openEditor("open-memory", memoryPage, "memoryRevision");
export const editorCommands = [openSettings, openIdentity, openMemory];
export const editorViews = [settingsView, identityView, memoryView, runView];
export const editorPages = [settingsPage, identityPage, memoryPage, runPage];
