import {
  defineCommandPaletteResource,
  defineExtension,
  defineKeybinding,
  defineSkill,
  defineTemplateType,
  l10n,
  packageAsset,
} from "@pstdio/sdk/extensions";
import { plannerTemplates } from "./extension-assets";
import { discloseParent, parentLane, queryParentLane } from "./src/commands/parent-lane";
import { queryTicketResources } from "./src/commands/query-ticket-resources";
import { templateCommands } from "./src/commands/template-commands";
import { ticketsPageTarget } from "./src/data/ticket-page-target";
import { plannerKeyboardCommands, plannerShortcuts } from "./src/keyboard";
import { plannerData } from "./src/planner-data";
import { ticketResourceKind } from "./src/resource-kinds";
import { createPlannerUi } from "./src/ui-contributions";

const plannerUi = createPlannerUi(import.meta.url);

const templateCommandRefs = {
  list: templateCommands.list.ref,
  read: templateCommands.read.ref,
  save: templateCommands.save.ref,
  delete: templateCommands.delete.ref,
};

export default defineExtension({
  boardLanes: [parentLane],
  ...plannerData,
  translations: {
    es: packageAsset("./l10n/es.json", import.meta.url),
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
  },

  commands: [...plannerData.commands, queryParentLane, discloseParent, ...plannerKeyboardCommands],
  views: plannerUi.views,
  pages: plannerUi.pages,
  placements: plannerUi.placements,
  viewMenus: plannerUi.viewMenus,

  keybindings: [
    ...plannerShortcuts,
    defineKeybinding({
      id: "go-review-queue",
      layer: "go",
      key: "R",
      sticky: true,
      action: plannerUi.reviewQueueTarget,
    }),
    defineKeybinding({ id: "go-tickets", layer: "go", key: "K", sticky: true, action: ticketsPageTarget }),
  ],
  navigationTrees: plannerUi.navigationTrees,
  settingsPanels: plannerUi.settingsPanels,
  settingsSections: plannerUi.settingsSections,

  commandPaletteResources: [
    defineCommandPaletteResource({
      id: "tickets",
      title: l10n("commandPaletteResources.tickets.title", "Tickets"),
      resourceKind: ticketResourceKind.ref,
      query: queryTicketResources,
    }),
  ],

  templateTypes: [
    defineTemplateType({
      id: "ticket",
      label: "Ticket",
      description: "Ticket templates",
      order: 10,
      commands: templateCommandRefs,
    }),
    defineTemplateType({
      id: "prompt",
      label: "Prompt",
      description: "Prompt templates",
      order: 20,
      commands: templateCommandRefs,
    }),
    defineTemplateType({
      id: "document",
      label: "Document",
      description: "Document templates",
      order: 30,
      commands: templateCommandRefs,
    }),
  ],

  templates: plannerTemplates,

  skills: [
    defineSkill({
      id: "create-proposal",
      title: "Create a proposal",
      source: packageAsset("./skills/create-proposal", import.meta.url),
    }),
    defineSkill({
      id: "create-sub-tickets",
      title: "Create sub-tickets",
      source: packageAsset("./skills/create-sub-tickets", import.meta.url),
    }),
    defineSkill({
      id: "create-ticket",
      title: "Create a ticket",
      source: packageAsset("./skills/create-ticket", import.meta.url),
    }),
    defineSkill({
      id: "implement-ticket",
      title: "Implement a ticket",
      source: packageAsset("./skills/implement-ticket", import.meta.url),
    }),
    defineSkill({
      id: "refine-ticket",
      title: "Refine a ticket",
      source: packageAsset("./skills/refine-ticket", import.meta.url),
    }),
  ],
});
