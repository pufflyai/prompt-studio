import type { ExtensionDiagnostic } from "pstdio-api-contracts";
import type { RecordsSkillsInput, SkillContext, SkillUnit } from "./types";

const report = (
  input: RecordsSkillsInput,
  context: SkillContext,
  unit: SkillUnit,
  diagnostics: ExtensionDiagnostic[],
) =>
  input.catalog.reportContributionDiagnostics({
    projectId: context.projectId,
    generation: context.snapshot.generation,
    sourcePath: unit.sourcePath,
    contributionId: unit.source.contributionId,
    diagnostics,
  });

/** Keep only bounded disposable diagnostics, replacing rows touched by this source window. */
export const reportSkillPage = (
  input: RecordsSkillsInput,
  context: SkillContext,
  unit: SkillUnit,
  page: { diagnostics: ExtensionDiagnostic[]; readIds: string[] },
) => {
  const cached = context.diagnostics.get(unit.id) ?? new Map<string, ExtensionDiagnostic>();
  for (const id of page.readIds) cached.delete(id);
  let omitted = cached.has("");
  for (const diagnostic of page.diagnostics) {
    const id = String(diagnostic.metadata?.recordId ?? "");
    if (cached.has(id) || cached.size < 100) cached.set(id, diagnostic);
    else omitted = true;
  }
  if (omitted)
    cached.set("", {
      code: "contribution_diagnostics_truncated",
      severity: "warning",
      message: "Additional invalid skill records omitted.",
    });
  context.diagnostics.set(unit.id, cached);
  report(input, context, unit, [...cached.values()]);
};
export const clearSkillDiagnostics = (input: RecordsSkillsInput, context: SkillContext, unit: SkillUnit) => {
  context.diagnostics.delete(unit.id);
  report(input, context, unit, []);
};
