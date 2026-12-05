import {
  defineExtension,
  defineHarness,
  defineHook,
  defineNavigationItem,
  defineSkill,
  l10n,
  packageAsset,
  workbenchModes,
  workspaceEvents,
} from "@pstdio/sdk/extensions";
import { channelContributions } from "./src/channels-contributions";
import { cloudController } from "./src/cloud";
import { eventHooks } from "./src/events";
import { createHermesHarness } from "./src/harness";
import { instanceCommands } from "./src/instance";
import { pageContributions } from "./src/page/contributions";
import { WORKSPACE_SKILLS_DIR } from "./src/profile";
import { hermesServer, localGateway } from "./src/remote";
import { supervisionCommands, supervisionSchedule } from "./src/supervision";

const [hermesPage] = pageContributions.pages;

const skill = (id: string, title: string) =>
  defineSkill({ id, title, source: packageAsset(`./skills/${id}`, import.meta.url) });

export default defineExtension({
  defaultLocale: "en",
  translations: {
    es: packageAsset("./l10n/es.json", import.meta.url),
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
  },
  connections: [localGateway, hermesServer, cloudController],
  harnesses: [defineHarness(createHermesHarness())],
  views: [...pageContributions.views, ...channelContributions.views],
  pages: pageContributions.pages,
  resourceKinds: pageContributions.resourceKinds,
  settingsPanels: channelContributions.settingsPanels,
  commands: [
    ...supervisionCommands,
    ...Object.values(instanceCommands),
    ...pageContributions.commands,
    ...channelContributions.commands,
  ],
  schedules: [supervisionSchedule, ...pageContributions.schedules],
  navigationItems: [
    defineNavigationItem({
      id: "hermes",
      label: l10n("hermes.title", "Supervisor"),
      icon: "feather",
      owner: workbenchModes.project,
      slot: "content",
      group: "",
      action: { kind: "page", page: hermesPage!.ref },
    }),
  ],
  skills: [
    skill("supervise-project", "Supervise a project"),
    skill("refine-tickets", "Refine draft tickets"),
    skill("implement-tickets", "Implement ready tickets"),
    skill("sweep-stuck-work", "Sweep stuck work"),
    skill("review-tickets", "Review finished tickets"),
  ],
  hooks: [
    ...channelContributions.hooks,
    ...eventHooks,
    // Like Pi: keep the project's skills in the workspace; each turn copies them into the Hermes profile.
    defineHook({
      id: "provision",
      event: workspaceEvents.provision,
      async run(ctx) {
        const skills = (await ctx.skills?.list()) ?? [];
        await ctx.workspaceFiles?.syncDir(
          WORKSPACE_SKILLS_DIR,
          skills.flatMap((skill) =>
            skill.files.map((file) => ({ path: `${skill.name}/${file.path}`, content: file.content })),
          ),
        );
      },
    }),
  ],
});
