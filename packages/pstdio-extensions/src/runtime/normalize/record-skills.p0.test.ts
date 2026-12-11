import { expect, test } from "bun:test";
import { type HostExtensionDefinition, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { normalizeExtensionSources } from "../normalize";

const normalize = (contribution: unknown, kinds: unknown = { skill: { indexes: [{ equality: ["name"] }] } }) =>
  normalizeExtensionSources([
    {
      packagePath: "/fake/record-skills",
      sourcePath: "/fake/record-skills/extension.ts",
      sourceKind: "local_path",
      extensionApiMode: recordsExtensionApi,
      manifest: {
        id: "test.record-skills",
        publisher: "test",
        name: "record-skills",
        version: "1.0.0",
        main: "./extension.ts",
        enginesPstdio: "^0.7.0",
      },
      definition: {
        storage: { kinds },
        skills: [{ id: "project-skills", ref: { kind: "skill", id: "project-skills" }, ...(contribution as object) }],
      } as unknown as HostExtensionDefinition,
    },
  ]);

test("a records-backed skill declaration admits its own declared name-indexed kind without a package asset", () => {
  const runtime = normalize({ from: { records: { kind: "skill" } } });
  expect(runtime.skills).toHaveLength(1);
  expect(runtime.skills[0]?.contribution).toMatchObject({ from: { records: { kind: "skill" } } });
  expect(runtime.diagnostics).toEqual([]);
});

test.each([
  [{ from: { records: { kind: "missing" } } }, { skill: { indexes: [{ equality: ["name"] }] } }],
  [{ from: { records: { kind: "skill" } } }, { skill: {} }],
  [{ from: { records: { kind: "skill" } } }, { skill: { indexes: [{ equality: ["other"] }] } }],
  [
    {
      from: { records: { kind: "skill" } },
      source: { kind: "package-asset", path: "skill", baseUrl: "file:///fake/" },
      title: "Mixed",
    },
    { skill: { indexes: [{ equality: ["name"] }] } },
  ],
])("a malformed or unindexed records skill declaration is diagnosed and never admitted", (contribution, kinds) => {
  const runtime = normalize(contribution, kinds);
  expect(runtime.skills).toEqual([]);
  expect(runtime.diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid_skill_records", extensionId: "test.record-skills" }),
  );
});
