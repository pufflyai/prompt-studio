import { daysUntil, isoDay, releaseDays, type ZiplineIssue } from "../apps/zipline-data";

export const pointsOf = (issues: readonly ZiplineIssue[]) => issues.reduce((sum, { estimate }) => sum + estimate, 0);
export const isOpen = (issue: ZiplineIssue) => issue.status !== "Done";
export const dayLabel = (offset: number) =>
  new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(isoDay(offset)));

/** Points still open at the end of each day, from the first day of the release until today. */
export const burndown = (issues: readonly ZiplineIssue[]) =>
  Array.from({ length: 1 - releaseDays.start }, (_, index) => {
    const day = releaseDays.start + index;
    const finished = issues.filter(({ completed }) => completed !== undefined && daysUntil(completed) <= day);
    return { label: dayLabel(day), value: pointsOf(issues) - pointsOf(finished) };
  });

const firstName = (name: string) => name.split(" ")[0]!;

/** One bar for each person. The work closest to done is at the bottom of the stack. */
export const loadByAssignee = (issues: readonly ZiplineIssue[]) => {
  const people = [...new Set(issues.map(({ assignee }) => assignee))].sort();
  return people.flatMap((assignee) => {
    const alone = people.filter((name) => firstName(name) === firstName(assignee)).length === 1;
    return ["In review", "In progress", "Backlog"].map((status) => ({
      label: alone ? firstName(assignee) : assignee,
      value: pointsOf(issues.filter((issue) => issue.assignee === assignee && issue.status === status)),
      group: status,
    }));
  });
};

export interface Risk {
  issue: ZiplineIssue;
  late: number;
  reason: string;
}
/** An issue is at risk when it is late, or when it should have started but still waits for another one. */
export const risksOf = (issues: readonly ZiplineIssue[]): Risk[] => {
  const byId = new Map(issues.map((issue) => [issue.id, issue]));
  return issues
    .filter(isOpen)
    .flatMap((issue) => {
      const late = -daysUntil(issue.due);
      if (late > 0) return [{ issue, late, reason: late === 1 ? "1 day late" : `${late} days late` }];
      const blocker = issue.dependsOn.map((id) => byId.get(id)).find((item) => item && isOpen(item));
      if (!blocker || blocker.due < issue.start) return [];
      return [{ issue, late, reason: `Waits for ${blocker.title}` }];
    })
    .sort((a, b) => b.late - a.late);
};
