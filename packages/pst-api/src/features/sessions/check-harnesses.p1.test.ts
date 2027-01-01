import { expect, test } from "bun:test";

import { checkHarnesses } from "./check-harnesses";

test("saved choices share one catalog read and reject unavailable models and invalid overrides", async () => {
  let calls = 0;
  const registry = {
    get: async (id: string, { projectId }: { projectId: string }) =>
      id === "code" && projectId === "project"
        ? {
            detect: async () => ({ available: true }),
            supportsTextGeneration: true,
            params: {
              effort: { type: "boolean" },
              required: { type: "boolean", required: true },
              other: { type: "boolean", required: true, defaultValue: false },
            },
            listModels: async () => {
              calls++;
              return [{ id: "fast", paramOverrides: { effort: null } }, { id: "full" }];
            },
          }
        : null,
  };
  const deps = {
    harnessRegistry: registry,
    preferencesDBService: { get: async () => ({ value: { value: { required: true } } }) },
  } as unknown as Parameters<typeof checkHarnesses>[0];
  const results = await checkHarnesses(deps, "project", [
    { harnessId: "code", model: "fast", params: { effort: true } },
    { harnessId: "code", model: "full", params: { effort: true } },
    { harnessId: "code", model: "gone" },
    { harnessId: "absent" },
    { harnessId: "code" },
  ]);
  expect(results[0]?.reason).toContain("effort");
  expect(results[1]).toEqual({ supportsTextGeneration: true, params: { effort: true, required: true, other: false } });
  expect(results[2]?.reason).toContain("gone");
  expect(results[3]?.reason).toContain("enabled");
  expect(results[4]).toMatchObject({ effectiveModel: "fast" });
  expect(calls).toBe(1);
});
