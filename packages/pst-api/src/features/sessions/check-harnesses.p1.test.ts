import { expect, test } from "bun:test";
import type { HarnessRegistryService } from "../harnesses/harness-registry-service";
import { checkHarnesses } from "./check-harnesses";

test("saved choices share one catalog read and reject unavailable models and invalid overrides", async () => {
  let calls = 0;
  const registry = {
    get: async (id: string, { projectId }: { projectId: string }) =>
      id === "code" && projectId === "project"
        ? {
            detect: async () => ({ available: true }),
            supportsTextGeneration: true,
            params: { effort: { type: "boolean" } },
            listModels: async () => {
              calls++;
              return [{ id: "fast", paramOverrides: { effort: null } }, { id: "full" }];
            },
          }
        : null,
  } as unknown as HarnessRegistryService;
  const results = await checkHarnesses(registry, "project", [
    { harnessId: "code", model: "fast", params: { effort: true } },
    { harnessId: "code", model: "full", params: { effort: true } },
    { harnessId: "code", model: "gone" },
    { harnessId: "absent" },
  ]);
  expect(results[0]?.reason).toContain("effort");
  expect(results[1]).toEqual({ supportsTextGeneration: true });
  expect(results[2]?.reason).toContain("gone");
  expect(results[3]?.reason).toContain("enabled");
  expect(calls).toBe(1);
});
