import {
  commandEvent,
  defineExtension,
  defineHook,
  defineKeybinding,
  defineSchedule,
  defineSkill,
  l10n,
  packageAsset,
} from "@pstdio/sdk/extensions";
import { createBranchTemplate, openPromptStudio, runPromptStudio } from "./src/branch-commands";
import { commands } from "./src/commands";
import { connection, templatePublisher } from "./src/connection";
import { recoverEnvironmentCleanup } from "./src/environment-cleanup";
import { runRecoveryIndex } from "./src/run-recovery";
import { settingsSchema } from "./src/settings";
import { environmentsView, navigation, remoteTestsPage, runsView } from "./src/workbench";

// Only log canonical IDs from command input. Parameters can contain shell commands and signed URLs.
const uuid = (value: unknown) =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null;

const workspaceCommands = [...commands, createBranchTemplate, runPromptStudio, openPromptStudio];

export default defineExtension({
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  settings: { properties: settingsSchema },
  storageIndexes: [runRecoveryIndex],
  connections: [connection, templatePublisher],
  commands: workspaceCommands,
  hooks: workspaceCommands.flatMap(({ id }) =>
    (["failed", "rejected"] as const).map((phase) =>
      defineHook({
        id: `log-${phase}-${id}`,
        event: commandEvent<typeof phase, Record<string, unknown>>({ kind: "command", id }, phase),
        run(ctx, event) {
          ctx.logger.error(`Cloud workspace command ${phase}`, {
            commandId: event.commandId,
            invocationId: event.invocationId,
            projectId: ctx.projectId,
            code: event.code ?? (phase === "failed" ? "handler_threw" : "command_rejected"),
            runId: uuid(event.params.runId),
            workspaceId: uuid(
              event.params.environmentId ?? event.params.environment ?? event.params.machineId ?? event.resource?.id,
            ),
            httpStatus: /\bHTTP (\d{3})\b/.exec(event.reason)?.[1] ?? null,
          });
        },
      }),
    ),
  ),
  schedules: [
    defineSchedule({
      id: "resume-environment-cleanup",
      title: recoverEnvironmentCleanup.title,
      schedule: "* * * * *",
      command: recoverEnvironmentCleanup.ref,
    }),
  ],
  views: [runsView, environmentsView],
  pages: [remoteTestsPage],
  navigationItems: [navigation],
  keybindings: [
    defineKeybinding({ id: "go-remote-tests", layer: "go", key: "R", sticky: true, action: navigation.action }),
  ],
  skills: [
    defineSkill({
      id: "run-tests-remotely",
      title: l10n("remote-testing.run-tests-remotely", "Run tests remotely"),
      description: l10n(
        "remote-testing.run-the-repository-s-test-suite-on-a-remote-pocketcoder-environment-and-manage-those-environments",
        "Run the repository's test suite on a remote PocketCoder environment and manage those environments.",
      ),
      source: packageAsset("./skills/run-tests-remotely", import.meta.url),
    }),
  ],
});
