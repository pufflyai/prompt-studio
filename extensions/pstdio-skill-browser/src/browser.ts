import {
  defineCommand,
  defineKeybinding,
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  packageAsset,
  viewDataEvents,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { filePresentation, treePresentation } from "./presentations";
import { renderSkill } from "./rich-views";
import { readSkill, selectedSkillFile } from "./skill-content";
import { skillNavigation } from "./skill-navigation";

const title = l10n("skills.title", "Skills");
const skill = defineResourceKind({ id: "skill", label: l10n("skill.title", "Skill"), icon: "sparkles" });
const viewer = defineComponentView({
  id: "skill",
  title,
  icon: "sparkles",
  presentation: filePresentation,
  source: {
    refreshEvents: [viewDataEvents.extensionCatalogChanged, viewDataEvents.resourcesChanged],
    load: async (ctx, { renderer }) => {
      const item = await readSkill(ctx, renderer.resource?.id);
      const file = item && selectedSkillFile(item, renderer.pageParams?.file);
      if (!file) return { emptyState: { title: "No skill content" } };
      return { fileName: file.path, filePath: file.path, content: file.content, editable: false };
    },
  },
});
// The list view is defined below, because its rows open the detail page.
const skillList = { kind: "view" as const, id: "skill-list" };
const skills = definePage({
  id: "skills",
  title,
  icon: "sparkles",
  path: "skills",
  mode: workbenchModes.project,
  main: { kind: "view", view: skillList, cardinality: "one", presentation: "page" },
  slots: [],
});
const detail = definePage({
  id: "skill",
  title: l10n("skill.title", "Skill"),
  icon: "sparkles",
  path: "skill",
  mode: workbenchModes.project,
  parent: skills.ref,
  resource: { kinds: [skill.ref] },
  params: { file: { type: "string", default: "SKILL.md" } },
  main: {
    kind: "view",
    view: viewer.ref,
    cardinality: "one",
    presentation: "page",
    tab: {
      query: async (ctx, { renderer }) => {
        const item = await readSkill(ctx, renderer.resource?.id);
        const file = item && selectedSkillFile(item, renderer.pageParams?.file);
        return { label: file?.path ?? l10n("skill.title", "Skill"), icon: "file-text" };
      },
      refreshEvents: [viewDataEvents.extensionCatalogChanged, viewDataEvents.resourcesChanged],
    },
  },
  slots: [],
});
const details = defineView({
  id: "skill-details",
  title: l10n("skill.details", "Skill details"),
  icon: "info",
  body: {
    kind: "webview",
    entry: packageAsset("./view.tsx", import.meta.url),
    capabilities: ["commands.query", "navigation.open"],
  },
});
const list = defineComponentView({
  id: "skill-list",
  title,
  presentation: treePresentation,
  source: {
    refreshEvents: [viewDataEvents.extensionCatalogChanged, viewDataEvents.resourcesChanged],
    body: async (ctx) => {
      const [items, catalog] = await Promise.all([ctx.skills?.list(), ctx.extensions?.list()]);
      return skillNavigation(items ?? [], catalog?.extensions ?? [], (item) => {
        const resource = {
          type: skill.id,
          id: item.id,
          label: item.title || item.name,
          extensionId: ctx.extensionId,
          projectId: ctx.projectId,
        };
        return { resource, target: { kind: "page" as const, page: detail.ref, resource } };
      });
    },
  },
});
export const commands = {
  open: defineCommand({
    id: "open",
    title,
    cli: true,
    run: (ctx) => ctx.navigation.open({ kind: "page", page: skills.ref }),
  }),
  list: defineCommand({
    id: "list",
    title: l10n("skills.list", "List skills"),
    cli: true,
    run: async (ctx) => (await ctx.skills?.list()) ?? [],
  }),
  read: defineCommand({
    id: "read",
    title: l10n("skills.read", "Read skill"),
    cli: true,
    params: { name: { type: "text" } },
    run: async (ctx, { name }) => readSkill(ctx, typeof name === "string" ? name : undefined),
  }),
};
export const browser = {
  resourceKinds: [skill],
  commands: Object.values(commands),
  views: [renderSkill(viewer, details.ref), list, details],
  pages: [skills, detail],
  navigationItems: [
    defineNavigationItem({
      id: "skills",
      label: title,
      icon: "sparkles",
      owner: workbenchModes.project,
      slot: "footer",
      action: { kind: "page", page: skills.ref },
    }),
  ],
  keybindings: [
    defineKeybinding({
      id: "go-skills",
      layer: "go",
      key: "S",
      sticky: true,
      action: { kind: "command", target: { command: commands.open.ref } },
    }),
  ],
};
