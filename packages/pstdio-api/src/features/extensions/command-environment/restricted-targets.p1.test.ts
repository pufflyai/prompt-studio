import { expect, setDefaultTimeout, test } from "bun:test";
import type { HarnessStartInput } from "pstdio-api-contracts";
import { createTestApp } from "../../../test-utils/create-test-app";
import { expectRejection } from "../../../test-utils/expect-rejection";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { createSessionsApi } from "./sessions";

setDefaultTimeout(30_000);

async function fixture(qualified = true) {
  const starts: HarnessStartInput[] = [];
  const done = Promise.withResolvers<{ status: "cancelled" }>();
  let target = {
    authorityRevision: "native-policy-one",
    label: "Owner-approved local inference · exact-model",
    model: "local/exact-model",
    params: { thinking: "off" },
  };
  let reads = 0;
  let onRead = (_count: number) => {};
  const app = await createTestApp({
    harnessRegistry: createTestHarnessRegistry([
      createTestHarnessRecord("restricted-target", {
        provider: {
          cwdRequirement: "optional",
          params: { thinking: { type: "select", options: [{ label: "Off", value: "off" }] } },
          capabilities: () => ["PromptOnlySessions"],
          ...(qualified
            ? {
                getRestrictedTarget: () => {
                  onRead(++reads);
                  return structuredClone(target);
                },
              }
            : {}),
          listModels: () => {
            throw new Error("Ordinary account/model discovery must not run.");
          },
          start: (_ctx, input) => {
            starts.push(input);
            return {
              done: done.promise,
              stop: () => {
                done.resolve({ status: "cancelled" });
              },
            };
          },
        },
      }),
    ]),
  });
  const project = await app.deps.projectService.create({ name: "Explicit restricted target" });
  const workspace = await app.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Default" });
  const scope = { projectId: project.id, project: { ...project, shorthand: "T" }, extensionId: "pstdio.test" };
  const api = createSessionsApi(app.deps, scope).restricted!;
  const harnessId = testHarnessId("restricted-target");
  const input = {
    contractVersion: 1 as const,
    key: "explicit-target",
    title: "Inert review",
    workspaceId: workspace.id,
    prompt: "Supplied inert data only.",
    limits: { timeoutMs: 30_000, maxOutputBytes: 1024 },
  };
  return {
    app,
    api,
    input,
    harnessId,
    starts,
    scope,
    change: () => {
      target = { ...target, authorityRevision: "native-policy-two" };
    },
    onRead: (fn: (count: number) => void) => {
      onRead = fn;
    },
  };
}
async function waitFor(predicate: () => boolean) {
  const deadline = Date.now() + 10_000;
  while (!predicate() && Date.now() < deadline) await Bun.sleep(10);
  expect(predicate()).toBe(true);
}

test("qualified target is explicit, scoped and separate from legacy capability", async () => {
  const f = await fixture();
  try {
    const target = (await f.api.qualifiedTarget!({ harnessId: f.harnessId }))!;
    expect(target).toMatchObject({
      contractVersion: 1,
      label: "Owner-approved local inference · exact-model",
      harness: { harnessId: f.harnessId, model: "local/exact-model", params: { thinking: "off" } },
    });
    expect(target?.id).toMatch(/^qualified-v1:[a-f0-9]{64}$/);
    expect(target).not.toHaveProperty("authorityRevision");
    const other = createSessionsApi(f.app.deps, { ...f.scope, extensionId: "pstdio.other" }).restricted!;
    expect((await other.qualifiedTarget!({ harnessId: f.harnessId }))?.id).not.toBe(target?.id);
    expect((await f.api.qualifiedTarget!({ harnessId: f.harnessId }))?.id).toBe(target?.id);
    expect(await f.api.qualifiedTargets!({ limit: 1 })).toEqual({ items: [target], nextCursor: null });
    f.change();
    expect((await f.api.qualifiedTarget!({ harnessId: f.harnessId }))?.id).not.toBe(target?.id);
  } finally {
    await f.app.close();
  }
  const legacy = await fixture(false);
  try {
    expect(await legacy.api.qualifiedTarget!({ harnessId: legacy.harnessId })).toBeNull();
    expect(await legacy.api.qualifiedTargets!({ limit: 1 })).toEqual({ items: [], nextCursor: null });
  } finally {
    await legacy.app.close();
  }
});

test("a failed G1 admission guard is not an accepted qualified-target recovery", async () => {
  const f = await fixture();
  try {
    const storage = await f.app.deps.extensionStorageService.open({
      owner: { workbenchId: f.scope.projectId, extensionId: f.scope.extensionId },
    });
    const records = storage.scopedRecords("project", f.scope.projectId);
    const id = records.id("admission-guard");
    await records.commit({ operationId: "on", edits: [{ recordId: id, replace: { enabled: true } }] });
    const before = await records.read(id);
    await records.commitIfCurrent({
      operationId: "off",
      edits: [{ recordId: id, expectedRevision: before.revision, set: { "/enabled": false } }],
    });
    const target = (await f.api.qualifiedTarget!({ harnessId: f.harnessId }))!;
    const input = { ...f.input, harness: target.harness, qualifiedTargetId: target.id };
    await expectRejection(
      f.api.submit({ ...input, precondition: { recordId: id, revision: before.revision } }),
    ).toThrow();
    expect(await f.api.get({ key: f.input.key })).toBeNull();
    f.change();
    const current = await records.read(id);
    await expectRejection(
      f.api.submit({ ...input, precondition: { recordId: id, revision: current.revision } }),
    ).toThrow("restricted_target_changed");
    expect(f.starts).toHaveLength(0);
    expect((await createSessionsApi(f.app.deps, f.scope).query()).items).toHaveLength(0);
  } finally {
    await f.app.close();
  }
});

test("qualified admission rejects forged identities and changed model or params before creating a session", async () => {
  const f = await fixture();
  try {
    const target = (await f.api.qualifiedTarget!({ harnessId: f.harnessId }))!;
    const input = { ...f.input, harness: target.harness, qualifiedTargetId: target.id };
    for (const invalid of [
      { ...input, qualifiedTargetId: "qualified-v1:forged" },
      { ...input, harness: { ...target.harness, model: "different/model" } },
      { ...input, harness: { ...target.harness, params: { thinking: "on" } } },
      { ...input, qualifiedTargetId: undefined },
    ])
      await expectRejection(f.api.submit(invalid)).toThrow("restricted_target");
    f.change();
    await expectRejection(f.api.submit(input)).toThrow("restricted_target");
    expect(f.starts).toHaveLength(0);
    expect((await createSessionsApi(f.app.deps, f.scope).query()).items).toHaveLength(0);
  } finally {
    await f.app.close();
  }
});

test("qualified launch preserves exact params and never reads ordinary model or project defaults", async () => {
  const f = await fixture();
  try {
    const target = (await f.api.qualifiedTarget!({ harnessId: f.harnessId }))!;
    const original = f.app.deps.preferencesDBService.get;
    f.app.deps.preferencesDBService.get = async () => {
      throw new Error("Ordinary project defaults must not run.");
    };
    let receipt: Awaited<ReturnType<typeof f.api.submit>>;
    try {
      receipt = await f.api.submit({ ...f.input, harness: target.harness, qualifiedTargetId: target.id });
    } finally {
      f.app.deps.preferencesDBService.get = original;
    }
    await waitFor(() => f.starts.length === 1);
    expect(f.starts[0]).toMatchObject({
      model: target.harness.model,
      params: { thinking: "off" },
      restriction: { qualifiedTarget: { authorityRevision: "native-policy-one", model: target.harness.model } },
    });
    expect(f.starts[0]?.cwd).toBeUndefined();
    expect(f.starts[0]).not.toHaveProperty("invocationToken");
    f.change();
    expect((await f.api.get({ key: f.input.key }))?.requestId).toBe(receipt.requestId);
    expect((await f.api.submit({ ...f.input, harness: target.harness, qualifiedTargetId: target.id })).requestId).toBe(
      receipt.requestId,
    );
    expect(f.starts).toHaveLength(1);
    await f.api.cancel({ key: f.input.key });
  } finally {
    await f.app.close();
  }
});

for (const changedAt of [3, 4])
  test(`a changed qualified target at launch check ${changedAt} starts no provider`, async () => {
    const f = await fixture();
    try {
      const target = (await f.api.qualifiedTarget!({ harnessId: f.harnessId }))!;
      f.onRead((count) => {
        if (count >= changedAt) f.change();
      });
      const receipt = await f.api.submit({ ...f.input, harness: target.harness, qualifiedTargetId: target.id });
      const deadline = Date.now() + 10_000;
      while ((await f.api.get({ key: f.input.key }))?.status !== "failed" && Date.now() < deadline) await Bun.sleep(10);
      expect((await f.api.get({ key: f.input.key }))?.status).toBe("failed");
      expect(f.starts).toHaveLength(0);
      expect((await f.api.get({ key: f.input.key }))?.requestId).toBe(receipt.requestId);
    } finally {
      await f.app.close();
    }
  });
