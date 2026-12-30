import { defineView, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { Controls } from "@pstdio/sdk/extensions/components";
import { plannerTicketsChanged } from "./events";
import { queryWorkflowSettings, saveWorkflowSettings } from "./views/workflow-settings";

export const statusSettings = defineView({
  id: "ticket-status-settings",
  title: "Ticket status",
  icon: "status-progress",
  body: {
    kind: "webview",
    entry: packageAsset("./views/status-settings-panel.tsx", import.meta.url),
    capabilities: ["commands.execute", "editing.session"],
  },
});
export const tagSettings = defineView({
  id: "ticket-tags-settings",
  title: l10n("settingsPanels.ticketTags.title", "Ticket tags"),
  icon: "tag",
  body: {
    kind: "webview",
    entry: packageAsset("./views/tags-settings-panel.tsx", import.meta.url),
    capabilities: ["commands.execute", "editing.session"],
  },
});
export const milestonesSettings = defineView({
  id: "timeline-settings",
  title: l10n("settingsPanels.timeline.title", "Milestones"),
  icon: "calendar",
  body: {
    kind: "webview",
    entry: packageAsset("./views/milestones-settings-panel.tsx", import.meta.url),
    capabilities: ["commands.execute", "commands.query"],
  },
});
export const workflowSettings = defineView({
  id: "workflow-settings",
  title: "Workflow & automation",
  icon: "Workflow",
  body: {
    kind: "composed",
    render: () => (
      <Controls
        query={queryWorkflowSettings}
        onApply={(ctx, input) => saveWorkflowSettings(ctx, input.values)}
        refreshEvents={[plannerTicketsChanged]}
      />
    ),
  },
});
