import { expect, test } from "bun:test";
import { createQualifiedTargetQueries, qualifiedRestrictedTargetId } from "./restricted-targets";

test("qualified consent identities bind every caller scope and native policy dimension", () => {
  const owner = { project_id: "project", owner_id: "owner", extension_id: "extension", device_id: "device" };
  const target = {
    authorityRevision: "native-one",
    label: "Approved local endpoint",
    model: "exact-model",
    params: { enabled: false, mode: "off" },
  };
  const key = qualifiedRestrictedTargetId(owner, "harness", target);
  for (const dimension of ["project_id", "owner_id", "extension_id", "device_id"] as const)
    expect(qualifiedRestrictedTargetId({ ...owner, [dimension]: "different" }, "harness", target)).not.toBe(key);
  expect(qualifiedRestrictedTargetId(owner, "different", target)).not.toBe(key);
  for (const change of [
    { authorityRevision: "native-two" },
    { label: "Different endpoint" },
    { model: "different-model" },
    { params: { enabled: true, mode: "off" } },
  ])
    expect(qualifiedRestrictedTargetId(owner, "harness", { ...target, ...change })).not.toBe(key);
  expect(qualifiedRestrictedTargetId(owner, "harness", { ...target, params: { mode: "off", enabled: false } })).toBe(
    key,
  );
});

test("qualified target pages bound discovery and advance through empty pages in stable order", async () => {
  const ids = ["ab", "aA", "a-"];
  const reads: string[] = [];
  const query = createQualifiedTargetQueries(
    {
      harnessRegistry: {
        list: async () => ids.map((id) => ({ id })),
        get: async (id: string) => ({
          capabilities: async () => ["PromptOnlySessions"],
          getRestrictedTarget: async () => {
            reads.push(id);
            return id === "a-" ? null : { authorityRevision: id, label: id, model: "exact-model" };
          },
        }),
      },
    } as never,
    "project",
    async () => ({ project_id: "project", owner_id: "owner", extension_id: "extension", device_id: "device" }),
  );
  const first = await query.qualifiedTargets({ limit: 1 });
  expect(first).toEqual({ items: [], nextCursor: "a-" });
  expect(reads).toEqual(["a-"]);
  const second = await query.qualifiedTargets({ limit: 1, cursor: first.nextCursor! });
  expect(second.items.map(({ harness }) => harness.harnessId)).toEqual(["aA"]);
  const third = await query.qualifiedTargets({ limit: 1, cursor: second.nextCursor! });
  expect(third.items.map(({ harness }) => harness.harnessId)).toEqual(["ab"]);
  expect(third.nextCursor).toBeNull();
  expect(reads).toEqual(["a-", "aA", "ab"]);
});
