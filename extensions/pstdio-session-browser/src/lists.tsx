import { defineView, l10n, viewDataEvents } from "@pstdio/sdk/extensions";
import { Action, Live, Tree } from "@pstdio/sdk/extensions/components";
import { browse, browsePage, browseWidget, browseWidgetPage, pinDroppedSession } from "./browse";
import { create } from "./navigation";
import { sessionPinsChanged } from "./session-pins";

export const list = defineView({
  id: "list",
  title: l10n("sessions.title", "Sessions"),
  icon: "messages-circle",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        searchable
        searchPlaceholder={l10n("sessions.search", "Search sessions")}
        defaultExpandedNodeIds={["workspace-sessions"]}
        structure={[{ id: "sessions", label: l10n("sessions.title", "Sessions"), collapsible: false }]}
        refreshEvents={[viewDataEvents.sessionsChanged, sessionPinsChanged]}
        body={browse}
        page={browsePage}
        onMove={pinDroppedSession}
      />
    ),
  },
});

// Experiment behind the `sessions_widget_enabled` flag: global search covers sessions, so the widget has none.
export const widgetList = defineView({
  id: "widget-list",
  title: l10n("sessions.title", "Sessions"),
  icon: "messages-circle",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Tree
          defaultExpandedNodeIds={["workspace-sessions"]}
          structure={[{ id: "sessions", collapsible: false }]}
          refreshEvents={[viewDataEvents.sessionsChanged, sessionPinsChanged]}
          body={browseWidget}
          page={browseWidgetPage}
          onMove={pinDroppedSession}
        />
        <Live>
          {(_ctx, { renderer }) => (
            <Action
              id="new"
              icon="plus"
              command={create.ref}
              params={{
                ...(renderer.resource?.type === "workspace" && { workspaceId: renderer.resource.id }),
                side: true,
              }}
            />
          )}
        </Live>
      </>
    ),
  },
});
