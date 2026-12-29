import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Include, Tab, Tabs } from "@pstdio/sdk/extensions/components";
import { fileView } from "./file-views";
import { relatedResourcesTitle, relatedResourcesView } from "./related-resources";
import { changesView, historyView, summaryView } from "./views";

const workspaceTitle = l10n("page.workspace", "Workspace");
const sessionHistoryTitle = l10n("page.sessionHistory", "Session history");
const filesTab = (
  <Tab id="files" title="Files" icon="files">
    <Include view={fileView} />
  </Tab>
);
const relatedResourcesTab = (
  <Tab id="related-resources" title={relatedResourcesTitle} icon="link">
    <Include view={relatedResourcesView} />
  </Tab>
);

export const workspaceView = defineView({
  id: "workspace",
  title: workspaceTitle,
  body: {
    kind: "composed",
    render: () => (
      <Tabs>
        {filesTab}
        <Tab id="changes" title="Changes" icon="file-diff">
          <Include view={changesView} />
        </Tab>
        {relatedResourcesTab}
      </Tabs>
    ),
  },
});
export const folderView = defineView({
  id: "folder",
  title: workspaceTitle,
  body: {
    kind: "composed",
    render: () => (
      <Tabs>
        {filesTab}
        {relatedResourcesTab}
      </Tabs>
    ),
  },
});
export const historyPageView = defineView({
  id: "workspace-history",
  title: sessionHistoryTitle,
  body: {
    kind: "composed",
    render: () => (
      <Tabs>
        <Tab id="history" title={sessionHistoryTitle} icon="history">
          <Include view={historyView} />
        </Tab>
        {relatedResourcesTab}
      </Tabs>
    ),
  },
});
export const overviewView = defineView({
  id: "overview",
  title: workspaceTitle,
  body: {
    kind: "composed",
    render: () => (
      <Tabs>
        <Tab id="overview" title={workspaceTitle} icon="info">
          <Include view={summaryView} />
        </Tab>
        {relatedResourcesTab}
      </Tabs>
    ),
  },
});
