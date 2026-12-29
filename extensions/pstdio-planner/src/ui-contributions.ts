import {
  defineNavigationTree,
  defineSettingsPanel,
  defineSettingsSection,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { planningNavigation } from "./planning-navigation";
import { milestonesSettings, statusSettings, tagSettings, workflowSettings } from "./settings-views";
import { attentionPanel, requestsPage, ticketBoardPanel, ticketDetailPage, ticketsPage } from "./ticket-pages";
import { ticketEditor, ticketLinks, ticketProperties, ticketRequests } from "./ticket-views";
import { ticketsBoard } from "./views/tickets-board";
import { workflowSettingKeys } from "./views/workflow-settings";

const settingsSection = defineSettingsSection({ id: "planner", title: "Project Planner", order: 25 });
const settings = { slot: workbenchSlots.projectSettings, section: settingsSection.ref };

export const plannerUi = {
  views: [
    statusSettings,
    ticketsBoard,
    ticketEditor,
    ticketLinks,
    ticketProperties,
    tagSettings,
    ticketRequests,
    workflowSettings,
    milestonesSettings,
    planningNavigation,
  ],
  pages: [ticketsPage, ticketDetailPage, requestsPage],
  placements: [ticketBoardPanel, attentionPanel],
  navigationTrees: [
    defineNavigationTree({
      id: "planning-navigation",
      owner: workbenchModes.project,
      slot: "content",
      resourceScope: "project",
      view: planningNavigation.ref,
    }),
  ],
  settingsSections: [settingsSection],
  settingsPanels: [
    defineSettingsPanel({
      id: "workflow-settings",
      view: workflowSettings.ref,
      settingKeys: workflowSettingKeys,
      ...settings,
    }),
    defineSettingsPanel({ id: "ticket-status", view: statusSettings.ref, ...settings }),
    defineSettingsPanel({ id: "ticket-tags", view: tagSettings.ref, ...settings }),
    defineSettingsPanel({ id: "timeline", view: milestonesSettings.ref, ...settings }),
  ],
};
