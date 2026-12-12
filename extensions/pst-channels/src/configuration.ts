import { defineCommand, definePage, defineView, l10n, params, workbenchModes } from "@pstdio/sdk/extensions";
import { channelCommands } from "./commands";
import { connectionCommands } from "./connection";
import { readConnection, readDestination } from "./store";

const expectedRevision = (value: unknown) => {
  if (typeof value !== "string" || !value) throw new Error("Open the editor from the current Channels table.");
  return value;
};

// Raw record revisions can be larger than the host's dialog parameter limit.
const snapshot = (revision: string) => Bun.CryptoHasher.hash("sha256", revision, "hex");

const workspaceEditor = defineView({
  id: "workspace-editor",
  title: l10n("connections.configure", "Change Slack workspace"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const current = await readConnection(ctx.storage);
      if (!current.value || snapshot(current.record.revision) !== renderer.pageParams?.revision) {
        throw new Error("The connection changed. Close this editor and reopen it.");
      }
      return {
        params: [{ id: "teamId", type: "text", name: "Slack workspace ID", defaultValue: current.value.teamId }],
        values: { teamId: current.value.teamId, revision: current.record.revision },
      };
    },
    async onApply(ctx, { values }) {
      // The controls renderer returns query values on Apply. Keep the editor's expected revision there.
      const outcome = await ctx.commands.execute(connectionCommands.configureConnection.ref, {
        params: { teamId: String(values.teamId ?? ""), revision: expectedRevision(values.revision) },
      });
      if (!outcome.ok) throw new Error(outcome.reason);
      ctx.navigation.open({
        kind: "dialog",
        page: workspaceDialog.ref,
        params: { revision: snapshot(outcome.value.revision) },
      });
    },
  },
});

const destinationEditor = defineView({
  id: "destination-editor",
  title: l10n("destinations.configure", "Change Slack destination"),
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const alias = String(renderer.pageParams?.alias ?? "");
      const current = await readDestination(ctx.storage, alias);
      if (!current.value || snapshot(current.record.revision) !== renderer.pageParams?.revision) {
        throw new Error("The destination changed. Close this editor and reopen it.");
      }
      return {
        params: [{ id: "channelId", type: "text", name: "Slack channel ID", defaultValue: current.value.channelId }],
        values: { channelId: current.value.channelId, alias, revision: current.record.revision },
      };
    },
    async onApply(ctx, { values }) {
      const outcome = await ctx.commands.execute(channelCommands.configureDestination.ref, {
        params: {
          alias: String(values.alias ?? ""),
          channelId: String(values.channelId ?? ""),
          revision: expectedRevision(values.revision),
        },
      });
      if (!outcome.ok) throw new Error(outcome.reason);
      ctx.navigation.open({
        kind: "dialog",
        page: destinationDialog.ref,
        params: { alias: String(values.alias ?? ""), revision: snapshot(outcome.value.revision) },
      });
    },
  },
});

const workspaceDialog = definePage({
  id: "workspace-editor",
  title: workspaceEditor.title,
  path: "channels-workspace-editor",
  mode: workbenchModes.project,
  params: { revision: { type: "string" } },
  main: { kind: "view", view: workspaceEditor.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

const destinationDialog = definePage({
  id: "destination-editor",
  title: destinationEditor.title,
  path: "channels-destination-editor",
  mode: workbenchModes.project,
  params: { alias: { type: "string" }, revision: { type: "string" } },
  main: { kind: "view", view: destinationEditor.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

const editWorkspace = defineCommand({
  id: "edit-workspace",
  title: workspaceEditor.title,
  async run(ctx) {
    const { record, value } = await readConnection(ctx.storage);
    if (!value) throw new Error("Add a Slack connection first.");
    if (value.desired || value.runId) throw new Error("Stop the Slack connection before changing the workspace.");
    ctx.navigation.open({ kind: "dialog", page: workspaceDialog.ref, params: { revision: snapshot(record.revision) } });
  },
});

const editDestination = defineCommand({
  id: "edit-destination",
  title: destinationEditor.title,
  params: { rowId: params.text({ required: true }) },
  async run(ctx, { rowId }) {
    const { record, value } = await readDestination(ctx.storage, rowId);
    if (!value) throw new Error("This Slack destination no longer exists.");
    ctx.navigation.open({
      kind: "dialog",
      page: destinationDialog.ref,
      params: { alias: value.alias, revision: snapshot(record.revision) },
    });
  },
});

export const configurationCommands = { editWorkspace, editDestination };
export const configurationPages = [workspaceDialog, destinationDialog];
export const configurationViews = [workspaceEditor, destinationEditor];
