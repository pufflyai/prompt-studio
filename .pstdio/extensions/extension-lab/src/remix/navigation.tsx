import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { daysUntil, isoDay, milestones } from "../apps/zipline-data";
import { examplesChanged } from "../state-events";
import { readIssues } from "../zipline-history";
import { remixPages } from "./refs";

const pages = [
  { id: "overview", label: "Overview", icon: "layout-dashboard" },
  { id: "board", label: "Board", icon: "columns-3" },
  { id: "plan", label: "Plan", icon: "git-fork" },
  { id: "brief", label: "Brief", icon: "file-text" },
] as const;

/** Remix's sidebar: its pages, then what is left before the next milestone. */
export const remixNavigationView = defineView({
  id: "remix-navigation",
  title: l10n("views.remixNavigation", "Remix"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={[examplesChanged]}
        body={async (ctx) => {
          const next = milestones.find(({ day }) => day >= 0);
          const open = (await readIssues(ctx)).filter(
            (issue) => issue.status !== "Done" && issue.milestone === next?.id,
          ).length;
          return [
            {
              id: "pages",
              label: "Zipline 4.2",
              collapsible: false,
              nodes: pages.map(({ id, label, icon }) => ({
                id,
                label,
                icon,
                target: { kind: "page" as const, page: remixPages[id] },
              })),
            },
            ...(next
              ? [
                  {
                    id: "next",
                    label: l10n("remix.nextMilestone", "Next milestone"),
                    collapsible: false,
                    nodes: [
                      {
                        id: "milestone",
                        label: `${next.label} in ${daysUntil(isoDay(next.day))} days`,
                        icon: "milestone",
                        badge: { label: `${open} open` },
                      },
                    ],
                  },
                ]
              : []),
          ];
        }}
      />
    ),
  },
});
