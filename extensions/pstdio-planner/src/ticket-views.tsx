import { defineView, l10n, packageAsset, viewDataEvents } from "@pstdio/sdk/extensions";
import { Activity, Controls, File, Include, Panel, Tree } from "@pstdio/sdk/extensions/components";
import { saveTicketContent } from "./commands/save-ticket-content";
import { listTicketFilesPage } from "./commands/ticket-files-page";
import { listTicketFilesTree } from "./commands/ticket-files-tree";
import { queryTicketProperties } from "./commands/ticket-properties/query";
import { updateTicketProperty } from "./commands/ticket-properties/update";
import { REVIEW_REQUEST_ICON } from "./data/review-request-summary";
import { plannerTicketsChanged } from "./events";
import { milestonesChanged } from "./milestones/contracts";
import { loadTicketText } from "./text-source";
import { ticketLinksStructure } from "./ticket-links-structure";

export const ticketLinks = defineView({
  id: "ticket-links",
  title: l10n("panels.ticketFiles.title", "Files"),
  icon: "Files",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        structure={ticketLinksStructure}
        body={listTicketFilesTree}
        page={listTicketFilesPage}
        refreshEvents={[
          plannerTicketsChanged,
          viewDataEvents.sessionsChanged,
          viewDataEvents.workspacesChanged,
          viewDataEvents.resourceAnchorsChanged,
          viewDataEvents.resourcesChanged,
        ]}
        defaultExpandedSectionIds={[
          "files",
          "parent",
          "depends-on",
          "required-by",
          "related",
          "sub-tickets",
          "workspaces",
          "sessions",
        ]}
      />
    ),
  },
});
/** The ticket's fields, then its files, tickets, workspaces and sessions. */
export const ticketProperties = defineView({
  id: "ticket-properties",
  icon: "sliders-horizontal",
  title: l10n("controls.ticketProperties.title", "Properties"),
  body: {
    kind: "composed",
    render: () => (
      <>
        <Controls
          query={(ctx, input) => queryTicketProperties(ctx, input.renderer.resource)}
          onValueChange={(ctx, input) => updateTicketProperty(ctx, input.renderer.resource, input)}
          refreshEvents={[plannerTicketsChanged, milestonesChanged]}
          emptyTitle={l10n("controls.ticketProperties.emptyTitle", "No ticket selected")}
        />
        <Include view={ticketLinks} />
      </>
    ),
  },
});
const propertiesPanel = (
  <Panel id="ticket.properties" side="right" toggle="floating">
    <Include view={ticketProperties} />
  </Panel>
);
export const ticketEditor = defineView({
  id: "ticket-editor",
  title: l10n("panels.ticketEditor.title", "Ticket"),
  body: {
    kind: "composed",
    render: () => (
      <>
        <File
          load={(ctx, input) => loadTicketText(ctx, { resource: input.renderer.resource })}
          refreshEvents={[plannerTicketsChanged]}
          // Code files keep ordinary saves; public Markdown sessions own their own projection.
          save={(ctx, input) => saveTicketContent(ctx, { content: input.content, resource: input.renderer.resource })}
        />
        <Activity />
        {propertiesPanel}
      </>
    ),
  },
});
const requestForms = defineView({
  id: "ticket-request-forms",
  title: l10n("requests.view.title", "Needs attention"),
  icon: REVIEW_REQUEST_ICON,
  body: {
    kind: "webview",
    entry: packageAsset("./views/ticket-review-requests.tsx", import.meta.url),
    capabilities: ["commands.execute", "commands.query"],
  },
});
export const ticketRequests = defineView({
  id: "ticket-requests",
  title: l10n("requests.view.title", "Needs attention"),
  icon: REVIEW_REQUEST_ICON,
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={requestForms} />
        {propertiesPanel}
      </>
    ),
  },
});
