import { l10n, type ViewContribution, type ViewRef } from "@pstdio/sdk/extensions";
import { Action, Panel, renderView } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { issueKind } from "../zipline-refs";
import { boardView } from "./board";
import { briefView } from "./brief";
import { advanceIssue } from "./commands";
import { issueView, propertiesView } from "./issue";

/** One panel that belongs to the page, beside whatever kind of view the page shows. */
const renderPage = <View extends ViewContribution>(view: View, panel: { id: string; view: ViewRef }) =>
  renderView(view, (body) => (
    <>
      <Panel id={panel.id} view={panel.view} side="right" defaultOpen />
      {body}
    </>
  ));

/** Declared once, next to the status it changes, this is also in the menu of every card that is an issue. */
const renderIssue = <View extends ViewContribution>(view: View) =>
  renderView(view, (body) => (
    <>
      <Action
        subject={issueKind}
        command={advanceIssue.ref}
        icon="arrow-right"
        disabledWhen={{ metadata: { done: true } }}
        disabledReason={l10n("remix.alreadyDone", "This issue is already done.")}
      />
      {body}
    </>
  ));

const activityView = webview("remix-activity", "Activity", ["commands.query"]);
const releaseNotesView = webview("remix-release-notes", "Release notes", ["commands.query"]);

const issueProperties = renderIssue(propertiesView);

export const remixViews = {
  overview: renderPage(webview("remix-overview", "Overview", ["commands.query"]), {
    id: "activity",
    view: activityView.ref,
  }),
  board: boardView,
  plan: webview("remix-plan", "Plan", ["commands.query"]),
  brief: renderPage(briefView, { id: "notes", view: releaseNotesView.ref }),
  issue: renderPage(issueView, { id: "properties", view: issueProperties.ref }),
};
export const remixPanels = [activityView, releaseNotesView, issueProperties];
