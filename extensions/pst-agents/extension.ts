import { defineExtension, defineKeybinding, defineSkill, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { commands, create } from "./src/commands";
import { editorCommands, editorPages, editorViews } from "./src/editors";
import { agentIndex, identityIndex, memoryIndex, runIndex } from "./src/indexes";
import { retentionCommands } from "./src/retention-commands";
import { agentResource, agentsNavigation, agentsPage, pages, runResource, views } from "./src/views";

export default defineExtension({
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  commands: [...commands, ...editorCommands, ...retentionCommands],
  storageIndexes: [agentIndex, identityIndex, memoryIndex, runIndex],
  resourceKinds: [agentResource, runResource],
  views: [...views, ...editorViews],
  pages: [...pages, ...editorPages],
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
