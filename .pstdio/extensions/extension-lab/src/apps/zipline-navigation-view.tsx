import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { readIssues } from "../zipline-history";
import { ziplinePages } from "../zipline-refs";

/** Zipline's sidebar. The tree marks the open page, and the backlog's row counts the work that is left. */
export const ziplineNavigationView = defineView({
  id: "zipline-navigation",
  title: l10n("views.zipline-navigation", "Zipline"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={[examplesChanged]}
        body={async (ctx) => {
          const open = (await readIssues(ctx)).filter((issue) => issue.status !== "Done").length;
          return [
            {
              id: "pages",
              label: l10n("zipline.release", "Release 4.2"),
              collapsible: false,
              nodes: [
                {
                  id: "board",
                  label: l10n("zipline.board", "Board"),
                  icon: "columns-3",
                  target: { kind: "page" as const, page: ziplinePages.board },
                },
                {
                  id: "backlog",
                  label: l10n("zipline.backlog", "Backlog"),
                  icon: "list",
                  ...(open && { badge: { label: String(open) } }),
                  target: { kind: "page" as const, page: ziplinePages.backlog },
                },
                {
                  id: "insights",
                  label: l10n("zipline.insights", "Insights"),
                  icon: "chart-no-axes-column",
                  target: { kind: "page" as const, page: ziplinePages.insights },
                },
              ],
            },
          ];
        }}
      />
    ),
  },
});
