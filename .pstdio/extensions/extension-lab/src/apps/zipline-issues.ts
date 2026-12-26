import { type IssueStatus, isoDay, type SampleIssue, type ZiplineIssue, ziplineIssues } from "./zipline-data";

export interface ZiplineState {
  /** Edited fields of sample issues, and complete issues created in the app. */
  issues: Record<string, Partial<ZiplineIssue>>;
  statuses: Record<string, IssueStatus>;
  /** The day each issue was finished. */
  completed: Record<string, string>;
  comments: Record<string, string[]>;
}

const dated = ({ startDay, dueDay, doneDay, ...issue }: SampleIssue) => ({
  ...issue,
  start: isoDay(startDay),
  due: isoDay(dueDay),
  completed: doneDay === undefined ? undefined : isoDay(doneDay),
});
/** Issues saved before plans had dates still open, with this plan. */
const undated = () => ({
  milestone: "candidate" as const,
  estimate: 3,
  start: isoDay(0),
  due: isoDay(7),
  completed: undefined,
  dependsOn: [],
});

/** Sample issues with their saved edits, followed by issues created in the app. */
export const allZiplineIssues = (state: Omit<ZiplineState, "comments">): ZiplineIssue[] => {
  const saved = state.issues ?? {};
  const seeded = new Set(ziplineIssues.map((issue) => issue.id));
  const created = Object.entries(saved)
    .filter(([id]) => !seeded.has(id))
    .map(([, issue]) => ({ ...undated(), ...(issue as ZiplineIssue) }));
  return [...ziplineIssues.map((issue) => ({ ...dated(issue), ...saved[issue.id] })), ...created].map((issue) => {
    const status = state.statuses[issue.id] ?? issue.status;
    const completed = state.completed?.[issue.id] || issue.completed || isoDay(0);
    return { ...issue, status, completed: status === "Done" ? completed : undefined };
  });
};

/** The values that boards and lists show, filter and group by. */
export const attributesOf = ({ id, status, priority, team, milestone, assignee, due }: ZiplineIssue) => ({
  id,
  status,
  priority,
  team,
  milestone,
  assignee,
  due,
});
