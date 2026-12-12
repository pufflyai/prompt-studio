import type { ExampleHost } from "../view-context";
import { ziplineInspector } from "../zipline-refs";
import { type IssueStatus, type ZiplineIssue, ziplineIssues } from "./zipline-data";

/** Sample issues with their saved edits, followed by issues created in the app. */
export const allZiplineIssues = (state: {
  issues: Record<string, ZiplineIssue>;
  statuses: Record<string, IssueStatus>;
}) => {
  const saved = state.issues ?? {};
  const seeded = new Set(ziplineIssues.map((issue) => issue.id));
  return [
    ...ziplineIssues.map((issue) => ({ ...issue, ...saved[issue.id] })),
    ...Object.values(saved).filter((issue) => !seeded.has(issue.id)),
  ].map((issue) => ({ ...issue, status: state.statuses[issue.id] ?? issue.status }));
};

/** Selects the issue and reveals the inspector, even when the side panel was closed. */
export const openZiplineIssue = async (host: ExampleHost, id: string) => {
  const { page } = await host.page.updateParams({ selection: id });
  await host.navigate({ kind: "panel", panel: { ...ziplineInspector, page } });
};
