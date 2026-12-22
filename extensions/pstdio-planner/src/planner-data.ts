import { defineExtension, l10n } from "@pstdio/sdk/extensions";
import { plannerCommands } from "./commands";
import { parentLaneOptions, parentLaneSetting } from "./commands/parent-lane";
import { savePlannerSettings } from "./commands/save-planner-settings";
import { ticketCollection } from "./commands/ticket-collection";
import { defaultMaxInProgress, maxInProgressSetting } from "./data/automation-policy";
import { migrateAttemptsHook, reconcileSyncedAttemptsHook } from "./data/migrate-attempts";
import { recoverRequestActivityHook, requestActivityHook } from "./data/request-activity";
import { plannerStorageIndexes } from "./data/storage-indexes";
import { dependencyBlockerHooks } from "./hooks/dependency-blockers";
import { reviewRequestCleanupHook } from "./hooks/review-request-cleanup";
import { ticketRenumberedHook } from "./hooks/ticket-renumbered";
import { worktreeCreatedHook } from "./hooks/worktree-created";
import { commands as milestoneCommands } from "./milestones/commands";
import { ticketResourceKind } from "./resource-kinds";
import { ticketText } from "./text-source";
import { readStatusSettings, saveStatusSettings } from "./ticket-status-settings";

// A command-only installation has the same records, settings, hooks and collection identity.
export const plannerData = defineExtension({
  collections: [ticketCollection],
  storageIndexes: plannerStorageIndexes(),
  textSources: [ticketText],
  settings: {
    properties: {
      "tickets.reactBoard": {
        type: "boolean",
        scope: "project",
        default: false,
        title: l10n("settings.reactTickets.title", "Enable React Tickets"),
        description: l10n(
          "settings.reactTickets.description",
          "Show the React board alongside Tickets in Project Planning.",
        ),
      },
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
  commands: [
    ...plannerCommands,
    parentLaneOptions,

    ...Object.values(milestoneCommands),
    readStatusSettings,
    saveStatusSettings,
    savePlannerSettings,
  ],
  resourceKinds: [ticketResourceKind],
  hooks: [
    ticketRenumberedHook,
    ...dependencyBlockerHooks,
    migrateAttemptsHook,
    reconcileSyncedAttemptsHook,
    worktreeCreatedHook,
    reviewRequestCleanupHook,
    requestActivityHook,
    recoverRequestActivityHook,
  ],
});
