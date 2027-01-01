import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { listProfiles, removeProfile, resolveProfile, saveProfile } from "./profiles";

test("edits preserve references, and a removed model never falls back to another choice", async () => {
  const ctx = makeCommandContext({ storage: createMemoryStorage(), params: {} });
  let available = true;
  Object.assign(ctx.sessions, {
    checkHarnesses: async () => [{ supportsTextGeneration: true, reason: available ? undefined : "Model unavailable" }],
  });
  const harness = { harnessId: "code", model: "light", params: { effort: "low" } };
  const appearance = { icon: "zap", color: "orange" };
  const saved = await saveProfile(ctx, { name: " Light ", harness, appearance, instructions: " Be concise. " });
  expect((await listProfiles(ctx)).profiles[0]).toMatchObject({ appearance, instructions: "Be concise." });
  expect(saved.name).toBe("Light");
  await expect(saveProfile(ctx, { name: "LIGHT", harness })).rejects.toThrow("name");
  const reference = { profileId: saved.id };
  const before = await resolveProfile(ctx, reference);
  const updated = await saveProfile(ctx, { ...reference, name: "Heavy", harness: { ...harness, model: "heavy" } });
  expect(updated.id).toBe(saved.id);
  expect(before).toMatchObject({ status: "ready", harness: { ...harness, instructions: "Be concise." } });
  expect(updated.instructions).toBeUndefined();
  expect(await resolveProfile(ctx, reference)).toMatchObject({ status: "ready", harness: { model: "heavy" } });
  available = false;
  await expect(resolveProfile(ctx, reference)).rejects.toThrow("Heavy");
  await expect(saveProfile(ctx, { name: "Invalid", harness })).rejects.toThrow("unavailable");
  await removeProfile(ctx, reference);
  expect(await resolveProfile(ctx, reference)).toEqual({ status: "missing" });
});

test("resolution returns current effective options without writing defaults into the profile", async () => {
  const ctx = makeCommandContext({ storage: createMemoryStorage(), params: {} });
  let effort = "low";
  Object.assign(ctx.sessions, {
    checkHarnesses: async () => [{ supportsTextGeneration: true, effectiveModel: "default", params: { effort } }],
  });
  const saved = await saveProfile(ctx, { name: "Default", harness: { harnessId: "code" } });
  effort = "high";
  expect(await resolveProfile(ctx, { profileId: saved.id })).toMatchObject({ harness: { params: { effort: "high" } } });
  expect((await listProfiles(ctx)).profiles[0]).toMatchObject({
    effectiveModel: "default",
    effectiveParams: { effort: "high" },
  });
  expect(saved.params).toBeUndefined();
});
