import { expect, test } from "bun:test";
import { projectCollectionItemId } from "@pstdio/sdk/data";
import { plannerStorage } from "./planner-storage.fixture";

import { withWriteGuard } from "./write-guard";

const context = () => ({ storage: plannerStorage(), projectId: crypto.randomUUID(), extensionId: "planner" });

test("an abandoned stored claim cannot block a new write after restarting", async () => {
  const ctx = context();
  const { records } = ctx.storage;
  await records.commit({
    operationId: records.ids.create(),
    edits: [
      {
        id: projectCollectionItemId(records.projectId, "timeline.write-claims", "plan"),
        kind: "timeline.write-claims",
        replace: {
          value: {
            key: "plan",
            token: "crashed-writer",
            startedAt: new Date().toISOString(),
          },
        },
      },
    ],
  });
  expect(await withWriteGuard(ctx, "plan", async () => "saved")).toBe("saved");
});

test("a successful write does not depend on storage being available for lock cleanup", async () => {
  const ctx = context();
  ctx.storage.records.commit = async () => {
    throw new Error("Storage unavailable during cleanup");
  };
  expect(await withWriteGuard(ctx, "plan", async () => "saved")).toBe("saved");
  expect(await withWriteGuard(ctx, "plan", async () => "saved again")).toBe("saved again");
});

test("live writers remain exclusive across callers and extension reloads", async () => {
  const ctx = context();
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const running = withWriteGuard(ctx, "plan", async () => {
    entered.resolve();
    await finish.promise;
  });
  await entered.promise;
  try {
    const reloaded = await import(`${import.meta.dir}/write-guard.ts?reload=${crypto.randomUUID()}`);
    await expect(reloaded.withWriteGuard({ ...ctx }, "plan", async () => "overlap")).rejects.toThrow(
      "Another Planner write",
    );
    expect(
      await withWriteGuard(
        ctx,
        "plan",
        async () => "overlap",
        () => "busy",
      ),
    ).toBe("busy");
    expect(await withWriteGuard(context(), "plan", async () => "independent")).toBe("independent");
    expect(await withWriteGuard(ctx, "tracks", async () => "independent")).toBe("independent");
  } finally {
    finish.resolve();
    await running;
  }
  expect(await withWriteGuard(ctx, "plan", async () => "next writer")).toBe("next writer");
});

test("failed or interrupted writes release ownership and preserve the original error", async () => {
  const ctx = context();
  const error = new Error("Write interrupted");
  await expect(
    withWriteGuard(ctx, "plan", async () => {
      throw error;
    }),
  ).rejects.toBe(error);
  expect(await withWriteGuard(ctx, "plan", async () => "recovered")).toBe("recovered");
});

test("queued writes wait for active ownership records before taking the guard", async () => {
  const { withQueuedWriteGuard } = await import("./write-guard");
  const ctx = context();
  const finish = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const order: string[] = [];
  const first = withWriteGuard(ctx, "attempt-launch", async () => {
    entered.resolve();
    await finish.promise;
    order.push("saved");
  });
  await entered.promise;
  const second = withQueuedWriteGuard(ctx, "attempt-launch", async () => {
    order.push("stopped");
  });
  expect(order).toEqual([]);
  finish.resolve();
  await Promise.all([first, second]);
  expect(order).toEqual(["saved", "stopped"]);
});

test.each([
  ["pstdio.pstdio-planner", "pstdio.planner"],
  ["pstdio.planner", "pstdio.pstdio-planner"],
])("renaming Planner from %s to %s preserves active write ownership", async (previousOwner, currentOwner) => {
  const ctx = context();
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const running = withWriteGuard({ ...ctx, extensionId: previousOwner }, "plan", async () => {
    entered.resolve();
    await finish.promise;
  });
  await entered.promise;
  try {
    const reloaded = await import(`${import.meta.dir}/write-guard.ts?rename=${crypto.randomUUID()}`);
    await expect(
      reloaded.withWriteGuard({ ...ctx, extensionId: currentOwner }, "plan", async () => "overlap"),
    ).rejects.toThrow("Another Planner write");
    let stopped = false;
    const queued = reloaded.withQueuedWriteGuard({ ...ctx, extensionId: currentOwner }, "plan", async () => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    finish.resolve();
    await Promise.all([running, queued]);
    expect(stopped).toBe(true);
  } finally {
    finish.resolve();
    await running;
  }
});
