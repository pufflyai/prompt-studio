import { Box, HStack, Icon, Link, Text } from "@chakra-ui/react";
import { resolveIconComponent } from "@pstdio/ui";
import { GanttChart, type GanttTask } from "@pstdio/ui/charts";
import type { DashboardDataSource } from "@pstdio/ui/dashboard-renderer";
import { statusOptions, ziplineStatuses } from "../apps/zipline-attributes";
import { daysUntil, type IssueStatus, milestones, releaseDays, type ZiplineIssue } from "../apps/zipline-data";
import { burndown, dayLabel, isOpen, loadByAssignee, pointsOf, risksOf } from "./release-math";

const nextMilestone = milestones.find(({ day }) => day >= 0) ?? milestones.at(-1)!;

interface SourceInput {
  issues: readonly ZiplineIssue[];
  open(issueId: string): void;
}

/** Zipline has no percentage for an issue, so its status says how far the work is. */
const progressOf: Record<IssueStatus, number> = { Backlog: 0, "In progress": 0.5, "In review": 0.9, Done: 1 };

/** Status and owner under each title. The chart hands back the same task it was given, issue included. */
const TaskOwner = ({ task }: { task: GanttTask }) => {
  const { status, assignee } = (task as GanttTask & { issue: ZiplineIssue }).issue;
  const look = statusOptions.find(({ value }) => value === status);
  return (
    <HStack gap="2xs" color="fg.muted" minW="0">
      {look ? <Icon as={resolveIconComponent(look.icon)} boxSize="3.5" color={`${look.color}.fg`} /> : null}
      <Text textStyle="label/S/regular" truncate>
        {status}, {assignee}
      </Text>
    </HStack>
  );
};

/** Only the milestone people work on now: the Plan page shows the whole release. */
const Schedule = ({ issues, open }: SourceInput) => (
  <GanttChart
    ariaLabel="Open issues of the next milestone by date"
    tasks={issues
      .filter((issue) => isOpen(issue) && issue.milestone === nextMilestone.id)
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((issue) => ({
        id: issue.id,
        label: issue.title,
        start: daysUntil(issue.start),
        end: daysUntil(issue.due) + 1,
        dependsOn: issue.dependsOn,
        progress: progressOf[issue.status],
        issue,
      }))}
    milestones={[{ id: nextMilestone.id, label: nextMilestone.label, value: nextMilestone.day }]}
    TaskBadges={TaskOwner}
    now={0}
    formatValue={(value) => dayLabel(Math.round(value))}
    onOpen={open}
  />
);

/**
 * The data a dashboard can show. People combine these with a widget kind when they edit the page,
 * so every source offers each shape it can, not only the one the default layout uses.
 */
export const dashboardSources = ({ issues, open }: SourceInput): DashboardDataSource[] => {
  const openIssues = issues.filter(isOpen);
  const total = pointsOf(issues);
  const left = pointsOf(openIssues);
  const remaining = burndown(issues);
  const risks = risksOf(issues);
  return [
    {
      id: "progress",
      name: "Completed work",
      metric: {
        value: `${Math.round((100 * (total - left)) / total)}%`,
        description: `${total - left} of ${total} points`,
      },
      series: remaining.map(({ label, value }) => ({ label, value: total - value })),
    },
    {
      id: "burndown",
      name: "Points left",
      metric: { value: left, description: `${openIssues.length} open issues` },
      series: remaining,
    },
    {
      id: "ship",
      name: "Launch date",
      metric: { value: `${releaseDays.ship} days`, description: dayLabel(releaseDays.ship) },
    },
    {
      id: "status",
      name: "Issues",
      metric: { value: issues.length, description: "Issues in this release" },
      series: ziplineStatuses.map((status) => ({
        label: status,
        value: issues.filter((issue) => issue.status === status).length,
      })),
    },
    {
      id: "load",
      name: "Open points",
      series: loadByAssignee(openIssues),
    },
    {
      id: "risk",
      name: "Issues at risk",
      metric: { value: risks.length, description: "Late or waiting for other work" },
      table: {
        data: risks.map(({ issue, reason }) => ({
          Issue: {
            sortValue: issue.title,
            display: (
              <Link
                as="button"
                display="block"
                maxW="full"
                color="fg"
                truncate
                title={issue.title}
                onClick={() => open(issue.id)}
              >
                {issue.title}
              </Link>
            ),
          },
          Why: reason,
        })),
      },
    },
    {
      id: "schedule",
      name: "Next milestone",
      // The titles keep their width, so a narrow page scrolls sideways instead of squeezing the bars.
      content: (
        <Box overflowX="auto">
          <Box minW="2xl">
            <Schedule issues={issues} open={open} />
          </Box>
        </Box>
      ),
    },
  ];
};
