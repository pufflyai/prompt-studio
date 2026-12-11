import { expect, test } from "bun:test";
import { qualifiedRestrictedTargetId } from "./restricted-targets";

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
