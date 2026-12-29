import {
  defineCommand,
  defineKeybinding,
  defineNavigationItem,
  defineNavigationTree,
  definePage,
  defineResourceKind,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { readSkill, selectedSkillFile } from "./skill-content";
import { details, list, refreshEvents, title, viewer } from "./views";

const skill = defineResourceKind({ id: "skill", label: l10n("skill.title", "Skill"), icon: "sparkles" });
const skills = definePage({
  id: "skills",
  title,
  icon: "sparkles",
  path: "skills",
  mode: workbenchModes.project,
  params: { file: { type: "string", default: "SKILL.md" } },
  view: viewer.ref,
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
  view: viewer.ref,
  tab: {
    query: async (ctx, { renderer }) => {
      const item = await readSkill(ctx, renderer.resource?.id);
      const file = item && selectedSkillFile(item, renderer.pageParams?.file);
      return { label: file?.path ?? l10n("skill.title", "Skill"), icon: "file-text" };
    },
    refreshEvents,
  },
});
export const commands = {
  open: defineCommand({
    id: "open",
    title,
    cli: true,
    run: async (ctx) => {
      const item = await readSkill(ctx);
      ctx.navigation.open(
        item
          ? {
              kind: "page",
              page: detail.ref,
              resource: {
                type: skill.id,
                id: item.id,
                label: item.title || item.name,
                extensionId: ctx.extensionId,
                projectId: ctx.projectId,
              },
            }
          : { kind: "page", page: skills.ref },
      );
    },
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
  views: [viewer, list, details],
  pages: [skills, detail],
  navigationItems: [
    defineNavigationItem({
      id: "skills",
      label: title,
      icon: "sparkles",
      owner: workbenchModes.project,
      slot: "footer",
      action: { kind: "command", target: { command: commands.open.ref } },
    }),
  ],
  navigationTrees: [
    defineNavigationTree({
      id: "skills",
      owner: skills.ref,
      view: list.ref,
      resourceScope: "project",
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
