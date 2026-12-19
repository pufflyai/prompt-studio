import { expect, test } from "bun:test";
import { createContributionDiagnostics } from "./contribution-diagnostics";

test("contribution reports are disposable, owner-bound and fenced by the accepted source generation", () => {
  let current = { generation: 1, sources: [{ id: "test.skills", sourcePath: "/skills/extension.ts" }] };
  const projection = createContributionDiagnostics({ readSnapshot: (id) => (id === "project" ? current : null) });
  const report = {
    projectId: "project",
    generation: 1,
    sourcePath: "/skills/extension.ts",
    contributionId: "project-skills",
    diagnostics: [{ code: "invalid_skill_record", severity: "warning" as const, message: "Missing SKILL.md" }],
  };
  expect(projection.report(report)).toBeTrue();
  const read = projection.read("project");
  expect(read).toEqual([
    expect.objectContaining({
      extensionId: "test.skills",
      sourcePath: "/skills/extension.ts",
      code: "invalid_skill_record",
    }),
  ]);
  read[0]!.message = "Caller mutation";
  expect(projection.read("project")[0]!.message).toBe("Missing SKILL.md");
  current = { ...current, generation: 2 };
  expect(projection.report(report)).toBeFalse();
  expect(projection.read("project")).toEqual([]);
  expect(projection.report({ ...report, generation: 2 })).toBeTrue();
  current = { ...current, sources: [] };
  expect(projection.read("project")).toEqual([]);
  expect(projection.report({ ...report, generation: 2 })).toBeFalse();
  expect(projection.report({ ...report, projectId: "other" })).toBeFalse();
});

test("new reports replace a contribution slot without mutating static diagnostics or retaining unbounded errors", () => {
  const current = Object.freeze({
    generation: 1,
    sources: [{ id: "test.skills", sourcePath: "/skills/extension.ts" }],
  });
  const projection = createContributionDiagnostics({ readSnapshot: () => current });
  const report = {
    projectId: "project",
    generation: 1,
    sourcePath: "/skills/extension.ts",
    contributionId: "project-skills",
  };
  projection.report({
    ...report,
    diagnostics: Array.from({ length: 110 }, (_, index) => ({
      code: "invalid_skill_record",
      severity: "warning",
      message: `Invalid ${index}`,
    })),
  });
  expect(projection.read("project")).toHaveLength(101);
  expect(projection.read("project").at(-1)?.metadata).toMatchObject({ omitted: 10 });
  projection.report({ ...report, diagnostics: [] });
  expect(projection.read("project")).toEqual([]);
  projection.report({ ...report, diagnostics: [{ code: "again", severity: "warning", message: "Again" }] });
  projection.clear();
  expect(projection.read("project")).toEqual([]);
});
