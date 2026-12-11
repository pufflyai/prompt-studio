import type { ExtensionDiagnostic } from "pstdio-api-contracts";

export interface ContributionDiagnosticReport {
  projectId: string;
  generation: number;
  sourcePath: string;
  contributionId: string;
  diagnostics: readonly ExtensionDiagnostic[];
}
type Snapshot = { generation: number; sources: readonly { id: string; sourcePath: string }[] };
type Slot = { sourcePath: string; diagnostics: ExtensionDiagnostic[] };

/** A disposable diagnostic projection; it never changes accepted definitions or executable admission. */
export const createContributionDiagnostics = (input: { readSnapshot(projectId: string): Snapshot | null }) => {
  const projects = new Map<string, { generation: number; slots: Map<string, Slot> }>();
  const read = (projectId: string) => {
    const snapshot = input.readSnapshot(projectId),
      project = projects.get(projectId);
    if (!snapshot || !project || snapshot.generation !== project.generation) {
      projects.delete(projectId);
      return [];
    }
    const sources = new Set(snapshot.sources.map((source) => source.sourcePath));
    for (const [key, slot] of project.slots) if (!sources.has(slot.sourcePath)) project.slots.delete(key);
    return structuredClone([...project.slots.values()].flatMap((slot) => slot.diagnostics));
  };
  return {
    read,
    report(report: ContributionDiagnosticReport) {
      const snapshot = input.readSnapshot(report.projectId);
      if (!snapshot || snapshot.generation !== report.generation) return false;
      const source = snapshot.sources.find((source) => source.sourcePath === report.sourcePath);
      if (!source) return false;
      let project = projects.get(report.projectId);
      if (!project || project.generation !== snapshot.generation) {
        project = { generation: snapshot.generation, slots: new Map() };
        projects.set(report.projectId, project);
      }
      const diagnostics = structuredClone(report.diagnostics.slice(0, 100));
      if (report.diagnostics.length > 100)
        diagnostics.push({
          code: "contribution_diagnostics_truncated",
          severity: "warning",
          message: "Additional contribution diagnostics omitted.",
          metadata: { omitted: report.diagnostics.length - 100 },
        });
      const key = JSON.stringify([report.sourcePath, report.contributionId]);
      if (!diagnostics.length) project.slots.delete(key);
      else
        project.slots.set(key, {
          sourcePath: report.sourcePath,
          diagnostics: diagnostics.map((diagnostic) => ({
            ...diagnostic,
            extensionId: source.id,
            sourcePath: source.sourcePath,
            metadata: { ...diagnostic.metadata, contributionId: report.contributionId },
          })),
        });
      return true;
    },
    clear(projectId?: string) {
      if (projectId === undefined) projects.clear();
      else projects.delete(projectId);
    },
  };
};
