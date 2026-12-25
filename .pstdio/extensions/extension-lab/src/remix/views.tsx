import { l10n, type ViewContribution } from "@pstdio/sdk/extensions";
import {
  Action,
  Column,
  composeView,
  defineComponentView,
  Live,
  NavigationAction,
  Panel,
  Row,
  renderView,
  Section,
} from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { advanceIssue, changeIssue, issueAttributes, issueKind, issueRows, readIssues } from "./source";

export const remixPages = [
  { id: "remix", label: "Board", icon: "columns-3" },
  { id: "remix-focus", label: "Focus", icon: "square-kanban" },
  { id: "remix-list", label: "List", icon: "list-tree" },
  { id: "remix-table", label: "Table", icon: "table" },
  { id: "remix-studio", label: "Studio", icon: "layout-dashboard" },
] as const;
type RemixPage = (typeof remixPages)[number]["id"];

const board = {
  refreshEvents: [examplesChanged],
  attributes: issueAttributes,
  query: issueRows,
  onAttributeChange: changeIssue,
  defaultSettings: {
    viewMode: "board" as const,
    columnGrouping: "status",
    rowGrouping: "none",
    displayProperties: ["priority", "assignee"],
  },
};

/** The declared order, as every board looked before layouts could be composed. */
const boardView = defineComponentView({
  id: "remix-board",
  title: l10n("views.remixBoard", "Board"),
  presentation: composeView("kanban", ({ toolbar, content, dialog }) => (
    <>
      {toolbar}
      {content}
      {dialog}
    </>
  )),
  source: board,
});

/** The same source: titles lead each card and the toolbar moves to the bottom edge. */
const focusView = defineComponentView({
  id: "remix-focus",
  title: l10n("views.remixFocus", "Focus"),
  presentation: composeView(
    "kanban",
    ({ toolbar, content, dialog }) => (
      <>
        {content}
        {toolbar}
        {dialog}
      </>
    ),
    ({ heading, title, properties }) => (
      <Column>
        {title}
        <Row>
          {properties}
          {heading}
        </Row>
      </Column>
    ),
  ),
  source: board,
});

const listView = defineComponentView({
  id: "remix-list",
  title: l10n("views.remixList", "By team"),
  presentation: composeView("resourceList", ({ toolbar, content, dialog }) => (
    <>
      {toolbar}
      {content}
      {dialog}
    </>
  )),
  source: {
    refreshEvents: [examplesChanged],
    attributes: issueAttributes,
    query: issueRows,
    onAttributeChange: changeIssue,
    defaultSettings: { columnGrouping: "team", displayProperties: ["status"] },
  },
});

const tableView = defineComponentView({
  id: "remix-table",
  title: l10n("views.remixTable", "Table"),
  presentation: composeView("dataTable", ({ toolbar, content, pagination }) => (
    <>
      <Row>
        {toolbar}
        {pagination}
      </Row>
      {content}
    </>
  )),
  source: {
    refreshEvents: [examplesChanged],
    columns: [
      { id: "id", label: "ID" },
      { id: "title", label: "Issue" },
      { id: "status", label: "Status", groupable: true },
      { id: "priority", label: "Priority", groupable: true },
      { id: "team", label: "Team", groupable: true },
      { id: "assignee", label: "Assignee", groupable: true },
    ],
    query: async (ctx, input) => ({
      rows: (await issueRows(ctx, input)).rows.map(({ id, title, attributes, resource }) => ({
        id,
        resource,
        values: { title, ...attributes },
      })),
    }),
  },
});

/** Turns a view into a page: a copy with its own ID and the links to the other layouts. */
const renderPage = (view: ViewContribution, id: RemixPage) =>
  renderView({ ...view, id: `${id}-page`, ref: { kind: "view", id: `${id}-page` } }, (body) => (
    <>
      <Live refreshEvents={[examplesChanged]}>
        {async (ctx) => {
          const issues = await readIssues(ctx);
          const open = issues.filter((issue) => issue.status !== "Done").length;
          return (
            <Section id="layouts" label="Layouts">
              {remixPages.map((page) => (
                <NavigationAction
                  key={page.id}
                  id={page.id}
                  icon={page.icon}
                  label={page.id === id ? `${page.label}, ${open} open` : page.label}
                  selected={page.id === id}
                  action={{ kind: "page", page: { kind: "page", id: page.id } }}
                />
              ))}
            </Section>
          );
        }}
      </Live>
      {body}
    </>
  ));

// An issue's row menu needs one Action. Every layout that shows an issue finds it here.
const renderIssueActions = <View extends ViewContribution>(view: View) =>
  renderView(view, (body) => (
    <>
      <Action
        subject={issueKind}
        command={advanceIssue.ref}
        icon="arrow-right"
        disabledWhen={{ metadata: { done: true } }}
        disabledReason="This issue is already done."
      />
      {body}
    </>
  ));

/** A view made of whole views: each panel keeps its own search, selection and scrolling. */
const studioView = renderView(tableView, (body) => (
  <>
    <Panel id="teams" view={listView.ref} side="left" defaultOpen />
    {body}
    <Panel id="board" view={focusView.ref} side="right" defaultOpen />
  </>
));

export const remixPageViews = [
  renderPage(renderIssueActions(boardView), "remix"),
  renderPage(focusView, "remix-focus"),
  renderPage(listView, "remix-list"),
  renderPage(tableView, "remix-table"),
  renderPage(studioView, "remix-studio"),
];
export const remixViews = [...remixPageViews, listView, focusView];
