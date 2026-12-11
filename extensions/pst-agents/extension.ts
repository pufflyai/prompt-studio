import { defineExtension, defineKeybinding, defineSkill, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { commands, create } from "./src/commands";
import { editorCommands, editorPages, editorViews } from "./src/editors";
import { agentIndex, memoryIndex, runIndex } from "./src/indexes";
import { learningCompletionHook, learningDispatch, learningSchedule } from "./src/learning-automation";
import { learningCommands } from "./src/learning-commands";
import { learningIndex } from "./src/learning-storage";
import { learningPages, learningResource, learningViewCommands, learningViews } from "./src/learning-views";
import { agentResource, agentsNavigation, agentsPage, pages, runResource, views } from "./src/views";

export default defineExtension({
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  commands: [...commands, ...editorCommands, ...learningCommands, ...learningViewCommands, learningDispatch],
  hooks: [learningCompletionHook],
  schedules: [learningSchedule],
  storageIndexes: [agentIndex, memoryIndex, runIndex, learningIndex],
  resourceKinds: [agentResource, runResource, learningResource],
  views: [...views, ...editorViews, ...learningViews],
  pages: [...pages, ...editorPages, ...learningPages],
  navigationItems: [agentsNavigation],
  keybindings: [
    defineKeybinding({
      id: "create-agent",
      layer: "create",
      key: "P",
      action: { kind: "command", target: { command: create.ref } },
    }),
    defineKeybinding({
      id: "go-agents",
      layer: "go",
      key: "P",
      sticky: true,
      action: { kind: "page", page: agentsPage.ref },
    }),
  ],
  skills: [
    defineSkill({
      id: "persistent-agents",
      title: l10n("agents.skill", "Use persistent agents"),
      source: packageAsset("./skills/persistent-agents", import.meta.url),
    }),
  ],
});
