import {
  defineCommandPaletteResource,
  defineExtension,
  defineKeybinding,
  defineSkill,
  defineTemplateType,
  l10n,
  packageAsset,
  savedViewsKind,
} from "@pstdio/sdk/extensions";
import { plannerTemplates } from "./extension-assets";
import { plannerCommands } from "./src/commands";
import { recoverTicketCleanupHook } from "./src/commands/delete-ticket";
import {
  discloseParent,
  parentLane,
  parentLaneOptions,
  parentLaneSetting,
  queryParentLane,
} from "./src/commands/parent-lane";
import { queryTicketResources } from "./src/commands/query-ticket-resources";
import { savePlannerSettings } from "./src/commands/save-planner-settings";
import { templateCommands } from "./src/commands/template-commands";
import { attemptModel } from "./src/data/attempt-model";
import { defaultMaxInProgress, maxInProgressSetting } from "./src/data/automation-policy";
import { boardModel } from "./src/data/board-model";
import { migrateAttemptsHook, reconcileSyncedAttemptsHook } from "./src/data/migrate-attempts";
import { milestoneProgressModel } from "./src/data/milestone-progress";
import { plannerKinds } from "./src/data/planner-kinds";
import { recoverRequestActivityHook, requestActivityHook } from "./src/data/request-activity";
import { reviewModel } from "./src/data/review-query-indexes";
import { laneModel } from "./src/data/ticket-lane-model";
import { navigationModel, ticketColumnModel, ticketOrderModel } from "./src/data/ticket-order-model";
import { ticketsPageTarget } from "./src/data/ticket-page-target";
import { suggestionModel } from "./src/data/ticket-suggestions";
import { dependencyBlockerHooks } from "./src/hooks/dependency-blockers";
import { reviewRequestCleanupHook } from "./src/hooks/review-request-cleanup";
import { ticketRenumberedHook } from "./src/hooks/ticket-renumbered";
import { worktreeCreatedHook } from "./src/hooks/worktree-created";
import { plannerKeyboardCommands, plannerShortcuts } from "./src/keyboard";
import { commands as milestoneCommands } from "./src/milestones/commands";
import { ticketText } from "./src/text-source";
import { readStatusSettings, saveStatusSettings } from "./src/ticket-status-settings";
import { createPlannerUi, ticketResourceKind } from "./src/ui-contributions";

const plannerUi = createPlannerUi(import.meta.url);

const templateCommandRefs = {
  list: templateCommands.list.ref,
  read: templateCommands.read.ref,
  save: templateCommands.save.ref,
  delete: templateCommands.delete.ref,
};

export default defineExtension({
  boardLanes: [parentLane],
  storage: {
    kinds: { ...plannerKinds, view: savedViewsKind },
    readModels: [
      suggestionModel,
      attemptModel,
      milestoneProgressModel,
      laneModel,
      boardModel,
      ticketOrderModel,
      ticketColumnModel,
      navigationModel,
      reviewModel,
    ],
  },
  textSources: [ticketText],
  settings: {
    properties: {
      [parentLaneSetting]: {
        type: "string",
        scope: "project",
        title: l10n("settings.parentLane.title", "Parent lane tag option"),
        description: l10n(
          "settings.parentLane.description",
          "Leave empty to show tickets with sub-tickets. Choose a tag option to show matching tickets in the lane instead of on the board.",
        ),
        options: { command: parentLaneOptions.ref, valueField: "id", labelField: "label" },
      },
      "workflow.statuses": {
        type: "object",
        scope: "project",
        title: l10n("settings.workflow.statuses.title", "Workflow status selections"),
        description: l10n(
          "settings.workflow.statuses.description",
          "Choose workflow statuses in Project Planner → Workflow & automation. Labels do not define behavior.",
        ),
      },
      "tickets.deleteLinkedWorkspaces": {
        type: "boolean",
        scope: "project",
        default: true,
        title: l10n("settings.tickets.deleteLinkedWorkspaces.title", "Delete linked workspaces"),
        description: l10n(
          "settings.tickets.deleteLinkedWorkspaces.description",
          "When a ticket is archived or deleted, delete its workspaces once no active ticket uses them. This removes the worktree, its branch, and any uncommitted changes.",
        ),
      },
      "refinement.updateCanvasDesign": {
        type: "boolean",
        scope: "project",
        default: true,
        title: l10n("settings.canvasDesign.title", "Update canvas designs for UI changes"),
        description: l10n(
          "settings.canvasDesign.description",
          "Update the canvas design before completing tickets that add or change UI.",
        ),
      },
      "implementation.adversarialReview": {
        type: "boolean",
        scope: "project",
        default: true,
        title: l10n("settings.implementation.adversarialReview.title", "Adversarial review"),
        description: l10n(
          "settings.implementation.adversarialReview.description",
          "Run an adversarial review before finishing ticket implementation.",
        ),
      },
      "implementation.reviewHarness": {
        type: "object",
        scope: "project",
        default: { harnessId: "" },
        title: l10n("settings.implementation.reviewHarness.title", "Reviewer model"),
        description: l10n(
          "settings.implementation.reviewHarness.description",
          "Select it in Project Planner → Workflow & automation. Without a selection, reviews use the Runtime default.",
        ),
      },
      "implementation.openPr": {
        type: "boolean",
        scope: "project",
        default: true,
        title: l10n("settings.implementation.openPr.title", "Open PR"),
        description: l10n(
          "settings.implementation.openPr.description",
          "Open a draft pull request when the change is ready and link it to the ticket.",
        ),
      },
      [maxInProgressSetting]: {
        type: "number",
        scope: "project",
        default: defaultMaxInProgress,
        title: l10n("settings.automation.maxInProgress.title", "Maximum in-progress tickets"),
        description: l10n(
          "settings.automation.maxInProgress.description",
          "Concurrent ticket limit for automations that use Planner's policy. Set to 0 to pause new automated starts.",
        ),
      },
      "implementation.defaultTargetBranch": {
        type: "string",
        scope: "project",
        default: "",
        title: l10n("settings.implementation.defaultTargetBranch.title", "Default target branch"),
        description: l10n(
          "settings.implementation.defaultTargetBranch.description",
          "Remote branch that new work targets. Clear it to use the repository default branch.",
        ),
      },
    },
  },

  defaultLocale: "en",
  translations: {
    es: packageAsset("./l10n/es.json", import.meta.url),
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
  },

  commands: [
    ...plannerCommands,
    parentLaneOptions,
    queryParentLane,
    discloseParent,
    ...plannerKeyboardCommands,
    ...Object.values(milestoneCommands),
    readStatusSettings,
    saveStatusSettings,
    savePlannerSettings,
  ],
  views: plannerUi.views,
  pages: plannerUi.pages,
  placements: plannerUi.placements,
  viewMenus: plannerUi.viewMenus,
  resourceKinds: [ticketResourceKind],
  keybindings: [
    ...plannerShortcuts,
    defineKeybinding({ id: "go-tickets", layer: "go", key: "K", sticky: true, action: ticketsPageTarget }),
  ],
  navigationTrees: plannerUi.navigationTrees,
  settingsPanels: plannerUi.settingsPanels,
  settingsSections: plannerUi.settingsSections,

  hooks: [
    ticketRenumberedHook,
    ...dependencyBlockerHooks,
    migrateAttemptsHook,
    reconcileSyncedAttemptsHook,
    worktreeCreatedHook,
    reviewRequestCleanupHook,
    requestActivityHook,
    recoverRequestActivityHook,
    recoverTicketCleanupHook,
  ],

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
