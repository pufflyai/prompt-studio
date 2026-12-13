import {
  defineCommand,
  defineExtension,
  defineKeybinding,
  defineSchedule,
  defineSkill,
  defineTheme,
  l10n,
  packageAsset,
  params,
  workspaceSlots,
} from "@pstdio/sdk/extensions";
import { repairRemovedCommand, repairRemovedSchedule } from "./merge-queue-repair";
import { repairDryRunCommand, repairDryRunSchedule } from "./release-dry-run-repair";
import { benchmarkCommands, syncCommandRef } from "./src/benchmarks/commands";
import { diagnosticsCommands } from "./src/diagnostics/commands";
import { commands as insightsCommands } from "./src/insights/commands";
import { analysisIndex } from "./src/insights/store";
import {
  ensurePreviewBuilder,
  getPreviewDockerTarget,
  releasePreviewStack,
  runPreviewOperation,
} from "./src/isolation-cleanup";
import { navigationTrees, pages, viewMenus, views } from "./src/pages";
import { healthSync, releaseCommands } from "./src/releases/commands";

const ISOLATED_COMMAND = ["bun", "run", "dev:isolated"];
const MANAGED_ISOLATED_COMMAND = ["bun", "--no-env-file", "./scripts/dev/dev-isolated.ts"];
const previewAttachmentId = "pstdio-dev-isolated-preview";
const previewScratchId = "pstdio-dev-isolated-files";
const releasePreviewCommandId = "workspace.release-isolation";
const HIGH_IMPACT_ISSUE_DISCOVERY_PROMPT = [
  "Inspect this repository for one high-impact user-facing bug, reliability failure, data-loss risk, security weakness, or material violation of its documented architecture.",
  "Read the applicable AGENTS.md files and relevant documents under documentation/references/architecture/. Run `bun run verify:boundaries`, then inspect documented ownership, layering, dependency direction, public/private package boundaries, and declared sources of truth. Treat only those documents and architecture checks as authoritative; do not invent architecture rules or propose preference-based rewrites.",
  "Apply these gates in order:",
  "1. Identify a plausible high-impact bug, security, reliability, data-integrity, or documented architecture-conformance issue. Reject routine maintenance, cleanup, documentation, test-only, dependency-hygiene, cosmetic, and developer-experience chores unless they demonstrate a material architecture violation.",
  "2. Check existing open and archived planner tickets. Stop if an equivalent issue is already tracked, was archived after being addressed, or was previously rejected; use the archived ticket's history and rejection rationale instead of recreating it.",
  "3. Reproduce the candidate safely with a focused existing test, diagnostic command, deterministic steps, failing architecture check, or a concrete code trace against a documented rule. Do not perform destructive, production-facing, or exploitative security validation. An unverified hypothesis does not qualify.",
  "4. Establish material impact and actionability for users, security, data integrity, reliability, or architecture before creating anything.",
  "5. Only when every gate passes, create exactly one evidence-backed planner ticket with the `pst pstdio.planner` CLI and save it with `pst pstdio.planner save-ticket`.",
  "For a reproduced defect, record the reproduction steps or failing command, observed result, expected result, material impact, relevant code area, and validation direction.",
  "For an architecture infraction, cite the governing rule, offending dependency or code path, concrete evidence, architectural risk, and intended boundary to restore.",
  "If any gate fails or no valuable reproduced fix is found, report that outcome and create no ticket. A no-ticket result is a successful run.",
  "Do not make source changes in this session.",
].join("\n");

const dashboardUrlFrom = (output: string) => {
  const match = output.match(/Dashboard:\s*(https?:\/\/\S+)/);
  if (!match) throw new Error("Dashboard URL was not printed by the isolated dev command.");
  return match[1];
};

const stackNameFrom = (workspaceId: string) => `pstdio-${workspaceId.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")}`;

export const browserOpenCommand = (url: string, platform = process.platform as string) => {
  if (platform === "darwin") return ["open", url];
  if (platform === "win32") return ["cmd", "/c", "start", "", url];
  return ["xdg-open", url];
};

const workspaceIdFrom = (ctx: { resource?: { type: string; id: string } }, commandParams: { workspaceId?: string }) => {
  const workspaceId = commandParams.workspaceId?.trim();
  if (workspaceId) return workspaceId;
  if (ctx.resource?.type !== "workspace") throw new Error("Workspace is required.");
  return ctx.resource.id;
};

const discoverHighImpactIssuesCommand = defineCommand({
  id: "issues.discover-high-impact",
  title: "Discover high-impact issues",
  async run(ctx, _commandParams) {
    const session = await ctx.sessions.create({
      title: "Discover high-impact issues",
      prompt: HIGH_IMPACT_ISSUE_DISCOVERY_PROMPT,
    });

    return { sessionId: session.id };
  },
});

const openInVscodeCommand = defineCommand({
  id: "workspace.open-in-vscode",
  title: "Open workspace in VS Code",
  cli: true,
  menus: [
    {
      slot: workspaceSlots.headerOverflow,
      label: "Open in VS Code",
      icon: "code",
    },
  ],
  params: {
    workspaceId: params.text({ label: "Workspace ID", required: false }),
  },
  async run(ctx, commandParams) {
    const workspaceId = workspaceIdFrom(ctx, commandParams);
    const workspace = await ctx.workspaces.get(workspaceId);
    const worktreePath = workspace?.root_path?.trim();
    if (!worktreePath) throw new Error("Workspace worktree path is required.");

    await ctx.process.spawnDetached({
      command: ["code", worktreePath],
      cwd: worktreePath,
    });

    return { worktreePath };
  },
});

const openInIsolationCommand = defineCommand({
  id: "workspace.open-in-isolation",
  title: "Open workspace in isolation",
  cli: true,
  menus: [
    {
      slot: workspaceSlots.headerOverflow,
      label: "Open in isolation",
      icon: "container",
    },
  ],
  params: {
    workspaceId: params.text({ label: "Workspace ID", required: false }),
  },
  async run(ctx, commandParams) {
    const workspaceId = workspaceIdFrom(ctx, commandParams);
    return runPreviewOperation(workspaceId, async () => {
      const workspace = await ctx.workspaces.get(workspaceId);
      const worktreePath = workspace?.root_path?.trim();
      if (!worktreePath) throw new Error("Workspace worktree path is required.");

      const attachments = ctx.workspaces.attachments;
      if (!attachments) throw new Error("This host does not support workspace preview cleanup.");
      const { stdout: runnerHelp } = await ctx.process.runOrThrow({
        command: [...MANAGED_ISOLATED_COMMAND, "--help"],
        cwd: worktreePath,
      });
      if (!runnerHelp.includes("PSTDIO_ISOLATED_BUILDER"))
        throw new Error("Update the workspace’s dev runner to a revision that supports managed preview storage.");
      const dockerTarget = await getPreviewDockerTarget(ctx.process);
      const stackName = stackNameFrom(workspaceId);
      const { path } = await attachments.allocateScratch(workspaceId, {
        id: previewScratchId,
        label: "Isolated preview files",
      });
      const { result } = await attachments.register(
        workspaceId,
        {
          id: previewAttachmentId,
          label: "Isolated development preview",
          commandId: `${ctx.extensionId}.command.${releasePreviewCommandId}`,
          params: dockerTarget,
        },
        async () => {
          await ensurePreviewBuilder(ctx.process, stackName, dockerTarget);
          return ctx.process.runOrThrow({
            command: [...MANAGED_ISOLATED_COMMAND, "--name", stackName],
            cwd: worktreePath,
            env: {
              DOCKER_CONTEXT: dockerTarget.dockerContext,
              COMPOSE_DISABLE_ENV_FILE: "1",
              PSTDIO_ISOLATED_SCRATCH: path,
              PSTDIO_ISOLATED_BUILDER: stackName,
              PSTDIO_ISOLATED_DOCKER_DAEMON: dockerTarget.dockerDaemonId,
            },
          });
        },
      );
      const dashboardUrl = dashboardUrlFrom(result.stdout);

      await ctx.process.spawnDetached({
        command: browserOpenCommand(dashboardUrl),
        cwd: worktreePath,
      });

      return { dashboardUrl, stackName, worktreePath };
    });
  },
});

const releaseIsolationCommand = defineCommand({
  id: releasePreviewCommandId,
  title: "Release workspace preview",
  mutating: true,
  params: { dockerContext: params.text(), dockerDaemonId: params.text() },
  async run(ctx, { dockerContext, dockerDaemonId }) {
    if (!ctx.workspaceId) throw new Error("Workspace is required.");
    await releasePreviewStack(ctx.process, stackNameFrom(ctx.workspaceId), dockerContext, dockerDaemonId);
  },
});

const stopIsolationCommand = defineCommand({
  id: "workspace.stop-isolation",
  title: "Stop workspace isolation",
  cli: true,
  menus: [
    {
      slot: workspaceSlots.headerOverflow,
      label: "Stop isolation",
      icon: "square",
    },
  ],
  params: {
    workspaceId: params.text({ label: "Workspace ID", required: false }),
  },
  async run(ctx, commandParams) {
    const workspaceId = workspaceIdFrom(ctx, commandParams);
    return runPreviewOperation(workspaceId, async () => {
      const workspace = await ctx.workspaces.get(workspaceId);
      const worktreePath = workspace?.root_path?.trim();
      if (!worktreePath) throw new Error("Workspace worktree path is required.");

      const attachments = ctx.workspaces.attachments;
      const records = await attachments?.list(workspaceId);
      if (attachments && records?.some((attachment) => attachment.id === previewAttachmentId))
        await attachments.release(workspaceId, previewAttachmentId);
      else
        await ctx.process.runOrThrow({
          command: [...ISOLATED_COMMAND, "--", "--name", stackNameFrom(workspaceId), "--down"],
          cwd: worktreePath,
        });

      await attachments?.release(workspaceId, previewScratchId);
      return { stackName: stackNameFrom(workspaceId), worktreePath };
    });
  },
});

export default defineExtension({
  commands: [
    discoverHighImpactIssuesCommand,
    openInVscodeCommand,
    openInIsolationCommand,
    stopIsolationCommand,
    releaseIsolationCommand,
    ...Object.values(benchmarkCommands),
    ...Object.values(releaseCommands),
    ...Object.values(diagnosticsCommands),
    ...insightsCommands,
    repairRemovedCommand,
    repairDryRunCommand,
  ],
  views,
  pages,
  // Experimental themes that exercise every `pstdio.uiCore` style; kept here until they are ready to bundle.
  themes: [
    defineTheme({
      id: "windows-98",
      title: l10n("themes.windows98.title", "Windows 98"),
      description: l10n(
        "themes.windows98.description",
        "A light palette with silver surfaces, navy selection, and desktop teal.",
      ),
      format: "vscode-color-theme",
      mode: "light",
      source: packageAsset("./themes/windows-98-color-theme.json", import.meta.url),
    }),
    defineTheme({
      id: "8-bit",
      title: l10n("themes.eightBit.title", "8-bit"),
      description: l10n(
        "themes.eightBit.description",
        "A dark arcade palette with violet surfaces and bright sprite colors.",
      ),
      format: "vscode-color-theme",
      mode: "dark",
      source: packageAsset("./themes/8-bit-color-theme.json", import.meta.url),
    }),
  ],
  storageIndexes: [analysisIndex],
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  navigationTrees,
  viewMenus,
  keybindings: [
    ...(
      [
        ["open", "O", openInVscodeCommand],
        ["isolate", "I", openInIsolationCommand],
        ["stop", "S", stopIsolationCommand],
        ["discover", "D", discoverHighImpactIssuesCommand],
      ] as const
    ).map(([id, key, command]) =>
      defineKeybinding({
        id: `keyboard-${id}`,
        layer: "current",
        targetScope: "project",
        key,
        action: { kind: "command", target: { command: command.ref } },
      }),
    ),
  ],
  skills: [
    defineSkill({
      id: "patch-release",
      title: "Patch release",
      source: packageAsset("./skills/patch-release", import.meta.url),
    }),
    defineSkill({
      id: "fix-release-pipeline",
      title: "Fix release pipeline",
      source: packageAsset("./skills/fix-release-pipeline", import.meta.url),
    }),
    defineSkill({
      id: "discord-release-announcement",
      title: "Discord release announcement",
      source: packageAsset("./skills/discord-release-announcement", import.meta.url),
    }),
    defineSkill({
      id: "write-blog-post",
      title: "Write a blog post",
      source: packageAsset("./skills/write-blog-post", import.meta.url),
    }),
    defineSkill({
      id: "analyze-agent-sessions",
      title: "Analyze agent sessions",
      source: packageAsset("./skills/analyze-agent-sessions", import.meta.url),
    }),
    defineSkill({
      id: "restore-repository",
      title: "Restore the Prompt Studio repository",
      source: packageAsset("./skills/restore-repository", import.meta.url),
    }),
  ],
  schedules: [
    defineSchedule({
      id: "daily-release-health",
      title: "Sync release pipeline health",
      schedule: "0 7 * * *",
      command: healthSync.ref,
    }),
    defineSchedule({
      id: "daily-issue-discovery",
      title: "Daily high-impact issue discovery",
      schedule: "0 12 * * *",
      command: discoverHighImpactIssuesCommand.ref,
      disabled: true,
    }),
    // Caches new release and run results before GitHub's artifact retention removes them.
    defineSchedule({
      id: "daily-benchmark-sync",
      title: "Daily benchmark result sync",
      schedule: "0 6 * * *",
      command: syncCommandRef,
    }),
    repairRemovedSchedule,
    repairDryRunSchedule,
  ],
});
