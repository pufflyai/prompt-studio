import { type IssueStatus, type ZiplineIssue, ziplineIssues } from "./zipline-data";
export const allZiplineIssues = (state: {
  issues: Record<string, ZiplineIssue>;
  statuses: Record<string, IssueStatus>;
}) =>
  [...ziplineIssues, ...Object.values(state.issues ?? {})].map((issue) => ({
    ...issue,
    status: state.statuses[issue.id] ?? issue.status,
  }));
