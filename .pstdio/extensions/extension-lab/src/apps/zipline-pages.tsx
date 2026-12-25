import { l10n, type ViewContribution } from "@pstdio/sdk/extensions";
import { Live, NavigationAction, renderView, Section } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { readIssues } from "../zipline-history";
import { ziplinePages } from "../zipline-refs";

const links = [
  { id: "board", label: l10n("zipline.board", "Board"), icon: "columns-3" },
  { id: "backlog", label: l10n("zipline.backlog", "Backlog"), icon: "list" },
  { id: "insights", label: l10n("zipline.insights", "Insights"), icon: "chart-no-axes-column" },
] as const;

/** The same three links on every page. The backlog's link counts the work that is left. */
export const renderZiplinePage = <View extends ViewContribution>(view: View, current: keyof typeof ziplinePages) =>
  renderView(view, (body) => (
    <>
      <Live refreshEvents={[examplesChanged]}>
        {async (ctx) => {
          const open = (await readIssues(ctx)).filter((issue) => issue.status !== "Done").length;
          return (
            <Section id="pages" label={l10n("zipline.pages", "Zipline pages")}>
              {links.map(({ id, label, icon }) => (
                <NavigationAction
                  key={id}
                  id={id}
                  label={id === "backlog" ? `Backlog ${open}` : label}
                  icon={icon}
                  selected={id === current}
                  action={{ kind: "page", page: ziplinePages[id] }}
                />
              ))}
            </Section>
          );
        }}
      </Live>
      {body}
    </>
  ));
