import { expect, spyOn, test } from "bun:test";
import { appHistoryFixture } from "../../../app-history-publication.fixture";
import { historyItemId } from "./identity";
import * as historyOwnership from "./relations-owner";

test("reconciliation checks cancellation after an awaited binding before admitting a descriptor write", async () => {
  const controller = new AbortController();
  const reason = new Error("Journal source owner retired");
  const bindingReturns: boolean[] = [];
  const create = historyOwnership.createHistoryLinkOwnership;
  const spy = spyOn(historyOwnership, "createHistoryLinkOwnership").mockImplementation((input) => {
    const ownership = create(input);
    return {
      ...ownership,
      bind: (...args) =>
        ownership.bind(...args).then((bound) => {
          if (bound?.source.entityId === "journal-source") {
            bindingReturns.push(controller.signal.aborted);
            // Fulfill the real binding, let its helper check run, then cancel before the caller resumes.
            queueMicrotask(() => queueMicrotask(() => controller.abort(reason)));
          }
          return bound;
        }),
    };
  });
  let f: Awaited<ReturnType<typeof appHistoryFixture>> | undefined;
  try {
    f = await appHistoryFixture(null);
    f.state.local.workspaces.create({
      id: "journal-source",
      project_id: "p",
      name: "Journal source",
      workspace_shorthand: "WS1",
    });
    let descriptorWrites = 0;
    f.beforeCommit((_owner, request) => {
      if (request.edits.some((edit) => "set" in edit && edit.set?.["/localSource"] !== undefined)) descriptorWrites++;
    });
    const result = await f.state.manager.core.history
      .reconcile("p", undefined, { signal: controller.signal })
      .catch((error: unknown) => error);
    expect(bindingReturns).toEqual([false]);
    expect(result).toBe(reason);
    expect(descriptorWrites).toBe(0);
    const row = await f.state.manager.records
      .forOwner({ projectId: "p", ownerId: "core", space: { type: "local-unclaimed" } })
      .get(historyItemId("workspace", "device-a", "journal-source"));
    expect(row).toBeUndefined();
  } finally {
    spy.mockRestore();
    await f?.close();
  }
});

for (const fails of [false, true]) {
  test(`entered descriptor write drains and preserves ${fails ? "its own failure" : "cancellation"}`, async () => {
    const f = await appHistoryFixture(null);
    const entered = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const controller = new AbortController();
    const reason = new Error("Journal owner closed");
    const failure = new Error("Descriptor completion failed");
    let pending: Promise<unknown> | undefined;
    try {
      f.state.local.workspaces.create({
        id: "entered-source",
        project_id: "p",
        name: "Entered source",
        workspace_shorthand: "WS1",
      });
      const forOwner = f.state.manager.records.forOwner;
      f.state.manager.records.forOwner = (owner) => {
        const records = forOwner(owner);
        return {
          ...records,
          async commit(request) {
            const result = await records.commit(request);
            if (request.edits.some((edit) => "set" in edit && edit.set?.["/localSource"] !== undefined)) {
              entered.resolve();
              await released.promise;
              if (fails) throw failure;
            }
            return result;
          },
        };
      };
      pending = f.state.manager.core.history
        .reconcile("p", undefined, { signal: controller.signal })
        .catch((error: unknown) => error);
      await entered.promise;
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      controller.abort(reason);
      await Promise.resolve();
      expect(settled).toBe(false);
      released.resolve();
      expect(await pending).toBe(fails ? failure : reason);
      const row = await forOwner({ projectId: "p", ownerId: "core", space: { type: "local-unclaimed" } }).get(
        historyItemId("workspace", "device-a", "entered-source"),
      );
      expect(row?.value.localSource).toMatchObject({ kind: "workspace", entityId: "entered-source" });
    } finally {
      released.resolve();
      await pending;
      await f.close();
    }
  });
}

test("an already aborted reconciliation admits no source claims or Records work", async () => {
  const f = await appHistoryFixture(null);
  try {
    await f.descriptor("not-admitted");
    await f.changeIdentity("alice");
    const controller = new AbortController();
    const reason = new Error("App history retired");
    controller.abort(reason);
    const result = await f.state.manager.core.history
      .reconcile("p", undefined, { signal: controller.signal })
      .catch((error: unknown) => error);
    expect(result).toBe(reason);
    expect(f.state.local.history.owner("workspace", "not-admitted")).toBeNull();
  } finally {
    await f.close();
  }
});

test("repair cancellation joins its first durable link edit and leaves later sources for a normal retry", async () => {
  const f = await appHistoryFixture();
  let stop = () => {};
  try {
    const resource = (id: string) => ({ type: "workspace" as const, id, projectId: "p", extensionId: "pstdio" });
    for (const id of ["target", "source-a", "source-b"])
      await f.state.manager.core.history.links.admit(resource(id), { create: true });
    for (const id of ["source-a", "source-b"])
      await f.state.manager.core.history.links.add(resource(id), [{ ...resource("target"), role: "context" }]);
    const records = f.state.manager.records.forOwner(f.owner());
    await records.commit({
      operationId: "ordinary-target-retirement",
      edits: [{ id: historyItemId("workspace", "device-a", "target"), kind: "history-workspace", delete: true }],
    });
    const controller = new AbortController();
    const reason = new Error("Repair owner retired");
    stop = f.state.manager.records.subscribeSpaceChanges("p", () => controller.abort(reason));
    const result = await f.state.manager.core.history
      .reconcile("p", undefined, { signal: controller.signal })
      .catch((error: unknown) => error);
    stop();
    expect(result).toBe(reason);
    const references = () =>
      Promise.all(
        ["source-a", "source-b"].map((id) => records.refs(historyItemId("workspace", "device-a", id), { dir: "out" })),
      );
    expect((await references()).flat()).toHaveLength(1);
    await f.state.manager.core.history.reconcile("p");
    expect((await references()).flat()).toHaveLength(0);
  } finally {
    stop();
    await f.close();
  }
});

test("reconciliation joins an entered handoff before cancellation and does not admit its next source", async () => {
  const f = await appHistoryFixture(null);
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  try {
    await f.descriptor("first");
    await f.descriptor("second");
    await f.changeIdentity("alice");
    let held = false;
    f.beforeCommit(async (_owner, request) => {
      if (held || !request.edits.some((edit) => "set" in edit && edit.set?.["/links"] !== undefined)) return;
      held = true;
      entered.resolve();
      await released.promise;
    });
    const controller = new AbortController();
    const reason = new Error("App history retired");
    pending = f.state.manager.core.history
      .reconcile("p", undefined, { signal: controller.signal })
      .catch((error: unknown) => error);
    await entered.promise;
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    controller.abort(reason);
    await Promise.resolve();
    expect(settled).toBe(false);
    released.resolve();
    expect(await pending).toBe(reason);
    const claimed = ["first", "second"].filter((id) => f.state.local.history.owner("workspace", id));
    expect(claimed).toHaveLength(1);
    expect(
      await f.state.manager.records.forOwner(f.owner()).get(historyItemId("workspace", "device-a", claimed[0]!)),
    ).toBeDefined();
  } finally {
    released.resolve();
    await pending;
    await f.close();
  }
});
