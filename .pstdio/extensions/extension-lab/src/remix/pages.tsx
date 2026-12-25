import { l10n, type ViewContribution, type ViewRef } from "@pstdio/sdk/extensions";
import { Action, Live, NavigationAction, Panel, renderView, Section } from "@pstdio/sdk/extensions/components";
import { daysUntil, isoDay, milestones } from "../apps/zipline-data";
import { webview } from "../definition";
import { examplesChanged } from "../state-events";
import { readIssues } from "../zipline-history";
import { issueKind } from "../zipline-refs";
import { boardView } from "./board";
import { briefView } from "./brief";
import { advanceIssue } from "./commands";
import { issueView, propertiesView } from "./issue";
import { remixPages } from "./refs";

const tabs = [
  { id: "overview", label: "Overview", icon: "layout-dashboard" },
  { id: "board", label: "Board", icon: "columns-3" },
  { id: "plan", label: "Plan", icon: "git-fork" },
  { id: "brief", label: "Brief", icon: "file-text" },
] as const;

/** The frame of every Remix page: links to the others, the page itself, and one panel that belongs to it. */
const renderPage = <View extends ViewContribution>(
  view: View,
  { current, panel }: { current?: (typeof tabs)[number]["id"]; panel?: { id: string; view: ViewRef } },
) =>
  renderView(view, (body) => (
    <>
      <Live refreshEvents={[examplesChanged]}>
        {async (ctx) => {
          const open = (await readIssues(ctx)).filter((issue) => issue.status !== "Done");
          const next = milestones.find(({ day }) => day >= 0);
          const waiting = open.filter((issue) => issue.milestone === next?.id).length;
          return (
            <>
              <Section id="pages" label="Remix pages">
                {tabs.map(({ id, label, icon }) => (
                  <NavigationAction
                    key={id}
                    id={id}
                    label={label}
                    icon={icon}
                    selected={id === current}
                    action={{ kind: "page", page: remixPages[id] }}
                  />
                ))}
              </Section>
              {next && current && (
                <Section id="next" label="Next milestone">
                  <NavigationAction
                    id="milestone"
                    icon="milestone"
                    label={`${next.label} in ${daysUntil(isoDay(next.day))} days, ${waiting} open`}
                    action={{ kind: "page", page: remixPages.plan }}
                  />
                </Section>
              )}
            </>
          );
        }}
      </Live>
      {panel && <Panel id={panel.id} view={panel.view} side="right" defaultOpen />}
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
    current: "overview",
    panel: { id: "activity", view: activityView.ref },
  }),
  board: renderPage(boardView, { current: "board" }),
  plan: renderPage(webview("remix-plan", "Plan", ["commands.query"]), { current: "plan" }),
  brief: renderPage(briefView, { current: "brief", panel: { id: "notes", view: releaseNotesView.ref } }),
  issue: renderPage(issueView, { panel: { id: "properties", view: issueProperties.ref } }),
};
export const remixPanels = [activityView, releaseNotesView, issueProperties];
