import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Include, Panel, Tab, Tabs } from "@pstdio/sdk/extensions/components";
import { relatedResourcesView } from "./related-resources";
import { changesView, historyView, summaryView } from "./views";

const workspaceTitle = l10n("page.workspace", "Workspace");
const sessionHistoryTitle = l10n("page.sessionHistory", "Session history");
const resources = (
  <Panel id="workspace.resources" side="right">
    <Include view={relatedResourcesView} />
  </Panel>
);

const workspacePage = (id: string, title: typeof workspaceTitle, tab: ReturnType<typeof Tab>) =>
  defineView({
    id,
    title,
    body: {
      kind: "composed",
      render: () => (
        <>
          <Tabs>{tab}</Tabs>
          {resources}
        </>
      ),
    },
  });

// The host supplies the Files tab when its extension is installed.
export const workspaceView = workspacePage(
  "workspace",
  workspaceTitle,
  <Tab id="changes" title="Changes" icon="file-diff">
    <Include view={changesView} />
  </Tab>,
);
export const historyPageView = workspacePage(
  "workspace-history",
  sessionHistoryTitle,
  <Tab id="history" title={sessionHistoryTitle} icon="history">
    <Include view={historyView} />
  </Tab>,
);
const summary = (
  <Tab id="overview" title={workspaceTitle} icon="info">
    <Include view={summaryView} />
  </Tab>
);
export const folderView = workspacePage("folder", workspaceTitle, summary);
export const overviewView = workspacePage("overview", workspaceTitle, summary);
