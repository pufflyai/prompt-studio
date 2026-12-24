import { defineExtension, defineKeybinding, defineSkill, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { activityPost, mirrorPost, postingRun } from "./src/activity-post";
import { openProjectAgent } from "./src/agent-directory";
import { uiCommands } from "./src/agent-ui";
import { agentContextResource } from "./src/agent-ui-views";
import { agentWorkspace } from "./src/agent-workspace";
import { commands } from "./src/commands";
import { editorCommands, editorPages, editorViews } from "./src/editors";
import { externalTargetCommands } from "./src/external-targets";
import { historyCommands } from "./src/history-commands";
import {
  agentIndex,
  channelApprovalIndex,
  externalWorkspaceIndex,
  identityIndex,
  learningIndex,
  memoryIndex,
  postIndex,
  runIndex,
  scheduledWakeIndex,
} from "./src/indexes";
import { retentionCommands } from "./src/retention-commands";
import { routineCommands, routineSchedule } from "./src/routine-commands";
import { occurrenceIndex, routineIndex } from "./src/routine-indexes";
import { routinePages, routineResources, routineViewCommands, routineViews } from "./src/routine-views";
import { scheduledWakeCompletionHook } from "./src/scheduled-wake-replies";
import { scheduledWakeCommands } from "./src/scheduled-wakes";
import { agentResource, agentsNavigation, pages, runResource, views } from "./src/views";

export default defineExtension({
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  commands: [
    activityPost,
    postingRun,
    openProjectAgent,
    ...uiCommands,
    ...commands,
    ...editorCommands,
    ...retentionCommands,
    ...routineCommands,
    ...scheduledWakeCommands,
    ...historyCommands,
    ...routineViewCommands,
    ...externalTargetCommands,
  ],
  hooks: [mirrorPost, scheduledWakeCompletionHook],
  schedules: [routineSchedule],
  workspaceTypes: [agentWorkspace],
  storageIndexes: [
    postIndex,
    agentIndex,
    channelApprovalIndex,
    externalWorkspaceIndex,
    identityIndex,
    memoryIndex,
    runIndex,
    scheduledWakeIndex,
    routineIndex,
    occurrenceIndex,
    learningIndex,
  ],
  resourceKinds: [agentResource, agentContextResource, runResource, ...routineResources],
  views: [...views, ...editorViews, ...routineViews],
  pages: [...pages, ...editorPages, ...routinePages],
  navigationTrees: [agentsNavigation],
  keybindings: [
    defineKeybinding({
      id: "create-agent",
      layer: "create",
      key: "P",
      action: { kind: "command", target: { command: openProjectAgent.ref } },
    }),
    defineKeybinding({
      id: "go-agents",
      layer: "go",
      key: "P",
      sticky: true,
      action: { kind: "command", target: { command: openProjectAgent.ref } },
    }),
  ],
  skills: [
    defineSkill({
      id: "persistent-agents",
      title: l10n("agents.skill", "Use Supervisor"),
      source: packageAsset("./skills/persistent-agents", import.meta.url),
    }),
  ],
});
