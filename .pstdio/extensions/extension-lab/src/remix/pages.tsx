import { defineView } from "@pstdio/sdk/extensions";
import { Include, Panel } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { boardView } from "./board";
import { briefView, releaseNotesView } from "./brief";
import { issueView, propertiesView } from "./issue";

const dashboard = webview("remix-overview", "Overview", ["commands.query"]);
const activityView = webview("remix-activity", "Activity", ["commands.query"]);

/** A panel can belong to a custom view as well as to a native one. */
const overview = defineView({
  ...dashboard,
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={dashboard} />
        <Panel id="activity" side="right" defaultOpen>
          <Include view={activityView} />
        </Panel>
      </>
    ),
  },
});

export const remixViews = {
  overview,
  board: boardView,
  plan: webview("remix-plan", "Plan", ["commands.query"]),
  brief: briefView,
  issue: issueView,
};
export const remixPanels = [activityView, releaseNotesView, propertiesView];
