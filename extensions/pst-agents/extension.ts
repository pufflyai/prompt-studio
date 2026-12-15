import { defineExtension, defineKeybinding, defineSkill, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { openProjectAgent } from "./src/agent-directory";
import { uiCommands } from "./src/agent-ui";
import { agentContextResource } from "./src/agent-ui-views";
import { agentWorkspace } from "./src/agent-workspace";
import { commands } from "./src/commands";
import { editorCommands, editorPages, editorViews } from "./src/editors";
import { externalApprovalPage, externalApprovalView } from "./src/external-approval-ui";
import { externalTargetCommands } from "./src/external-targets";
import { historyCommands } from "./src/history-commands";
import {
  agentIndex,
  channelApprovalIndex,
  externalWorkspaceIndex,
  identityIndex,
  memoryIndex,
  runIndex,
  scheduledWakeIndex,
} from "./src/indexes";
import { learningCompletionHook, learningDispatch, learningSchedule } from "./src/learning-automation";
import { learningCommands } from "./src/learning-commands";
import { learningIndex } from "./src/learning-storage";
import { learningPages, learningResource, learningViewCommands, learningViews } from "./src/learning-views";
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
    ...learningCommands,
    ...learningViewCommands,
    learningDispatch,
  ],
  hooks: [learningCompletionHook, scheduledWakeCompletionHook],
  schedules: [routineSchedule, learningSchedule],
  workspaceTypes: [agentWorkspace],
  storageIndexes: [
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
  resourceKinds: [agentResource, agentContextResource, runResource, ...routineResources, learningResource],
  views: [...views, ...editorViews, ...routineViews, ...learningViews, externalApprovalView],
  pages: [...pages, ...editorPages, ...routinePages, ...learningPages, externalApprovalPage],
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
