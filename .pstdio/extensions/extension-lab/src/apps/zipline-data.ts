import { openSamples } from "./zipline-samples-open";
import { shippedSamples } from "./zipline-samples-shipped";

export type IssueStatus = "Backlog" | "In progress" | "In review" | "Done";
export type IssuePriority = "High" | "Medium" | "Low";
export type MilestoneId = "alpha" | "beta" | "candidate" | "launch";

export interface ZiplineIssue {
  id: string;
  title: string;
  team: string;
  status: IssueStatus;
  priority: IssuePriority;
  assignee: string;
  /** The description, in Markdown. */
  summary: string;
  milestone: MilestoneId;
  /** Points. */
  estimate: number;
  /** Dates are ISO days, such as 2026-05-31. */
  start: string;
  due: string;
  completed?: string;
  dependsOn: string[];
}

/** Sample dates count from today, so the release always looks like it is halfway through. */
export interface SampleIssue extends Omit<ZiplineIssue, "start" | "due" | "completed"> {
  startDay: number;
  dueDay: number;
  doneDay?: number;
}

export const ziplineIssues: readonly SampleIssue[] = [...openSamples, ...shippedSamples];

export const releaseDays = { start: -16, ship: 11 };
export const milestones: readonly { id: MilestoneId; label: string; day: number }[] = [
  { id: "alpha", label: "Alpha", day: -5 },
  { id: "beta", label: "Beta", day: 3 },
  { id: "candidate", label: "Release candidate", day: 8 },
  { id: "launch", label: "Launch", day: releaseDays.ship },
];

const dayMs = 86_400_000;
export const isoDay = (offset: number, now = Date.now()) => new Date(now + offset * dayMs).toISOString().slice(0, 10);
/** Whole days from today to an ISO day. Past days are negative. */
export const daysUntil = (day: string, now = Date.now()) =>
  Math.round((Date.parse(day) - Date.parse(isoDay(0, now))) / dayMs);
