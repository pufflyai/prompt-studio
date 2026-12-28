import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { cloudPreview } from "../cloud-preview";
import { diagnosticError } from "../command-diagnostics";
import { publishBranchTemplate } from "./branch-templates";
import { transport, usesSignedInRunner } from "./cloud-runner";
import { startCollection } from "./collection";
import { projectRoot, runDeps } from "./context";
import { openPreview, requirePreviewBridge } from "./preview-bridge";
import { addPreviewLink, previewResource, sessionResource } from "./previews";
import { startRun } from "./runs";
import { withSourceArchive } from "./source";

const sourceParams = {
  path: params.text({
    label: l10n(
      "remote-testing.repository-folder-default-this-workspace",
      "Repository folder (default: this workspace)",
    ),
  }),
  ref: params.text({ label: l10n("remote-testing.git-ref-default-working-tree", "Git ref (default: working tree)") }),
  base: params.text({ label: l10n("remote-testing.comparison-base", "Comparison base (default: origin/main)") }),
};

export const createBranchTemplate = defineCommand({
  id: "templates.branch",
  title: l10n("remote-testing.publish-a-branch-template", "Publish a branch template"),
  cli: true,
  mutating: true,
  params: {
    ...sourceParams,
    kind: params.select({
      label: l10n("remote-testing.template-type", "Template type"),
      required: true,
      options: [
        { value: "tests", label: "Run tests", localizedLabel: l10n("remote-testing.run-tests", "Run tests") },
        {
          value: "preview",
          label: "Run project preview",
          localizedLabel: l10n("remote-testing.run-project-preview", "Run project preview"),
        },
      ],
    }),
  },
  async run(ctx, input) {
    if (input.kind !== "tests" && input.kind !== "preview")
      throw diagnosticError("preview_kind_invalid", "Choose tests or preview.");
    const kind = input.kind;
    return await withSourceArchive(
      ctx.process,
      input.path || (await projectRoot(ctx)),
      input.ref,
      async (source) => ({
        template: await publishBranchTemplate(ctx, kind, source, ctx.signal),
        revision: source.revision,
        sourceSha256: source.sha256,
      }),
      input.base,
    );
  },
});

export const runPromptStudio = defineCommand({
  id: "preview.run",
  title: l10n("remote-testing.run-project-preview", "Run project preview"),
  cli: true,
  mutating: true,
  params: {
    ...sourceParams,
    command: params.text({ label: l10n("remote-testing.preview-command", "Preview command") }),
    timeoutMinutes: params.number({
      label: l10n("remote-testing.preview-duration-in-minutes", "Preview duration in minutes"),
      default: 60,
    }),
    name: params.text({ label: l10n("remote-testing.preview-title", "Preview name shown on links") }),
    // pst fills this from the calling agent's session, which the preview then links to.
    sessionId: params.text({
      label: l10n("remote-testing.session-that-started-the-run", "Session that started the run"),
    }),
  },
  async run(ctx, input) {
    const timeoutMinutes = input.timeoutMinutes ?? 60;
    if (timeoutMinutes < 1 || timeoutMinutes > 90)
      throw diagnosticError("preview_duration_invalid", "Choose a preview duration from 1 to 90 minutes.");
    const deps = await runDeps(ctx);
    if (!deps.binding) {
      await requirePreviewBridge(ctx);
      if (!input.command?.trim())
        throw new Error("Pass --command to start the preview with an operator-managed template.");
    }
    const { record } = await startRun(
      deps,
      {
        root: input.path || (await projectRoot(ctx)),
        ref: input.ref,
        base: input.base,
        kind: "preview",
        command: input.command,
        name: input.name,
        sessionId: input.sessionId,
        timeoutMinutes,
      },
      ctx.signal,
    );
    await startCollection(ctx, record.runId);
    // The preview already runs, so a failed link must not report a failed launch.
    if (input.sessionId)
      await addPreviewLink(ctx, sessionResource(ctx, input.sessionId), record).catch((error) =>
        ctx.logger.warn("Could not link the preview to its session", { runId: record.runId, error: String(error) }),
      );
    return {
      runId: record.runId,
      workspaceId: record.environmentId,
      template: record.template,
      resource: previewResource(ctx, record),
    };
  },
});

export const openPromptStudio = defineCommand({
  id: "preview.open",
  title: l10n("remote-testing.open-project-preview", "Open the project preview"),
  cli: true,
  params: {
    workspaceId: params.text({
      label: l10n("remote-testing.preview-workspace-id", "Preview workspace ID"),
      required: true,
    }),
  },
  async run(ctx, { workspaceId }) {
    const values = await ctx.settings.all();
    if (!usesSignedInRunner(values)) return openPreview(ctx, workspaceId);
    if (!/^[a-f0-9-]{36}$/.test(workspaceId)) throw new Error("Invalid workspace ID.");
    const { api, manager } = await transport(ctx);
    const link = await api<{ url: string; expires_at: string }>({
      method: "POST",
      path: `/v1/workspaces/${workspaceId}/previews/web`,
      signal: ctx.signal,
    });
    return cloudPreview(link, manager, workspaceId, "web");
  },
});
