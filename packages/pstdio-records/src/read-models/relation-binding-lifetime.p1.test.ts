import { expect, spyOn, test } from "bun:test";
import { request, requestKey, reviewFixture, reviewModel } from "./relation.fixture";

test("closing the target binding during an owned file lease prevents late delivery while the source binding stays valid", async () => {
  const definition = structuredClone(reviewModel);
  definition.models.requests.fields = {
    ...definition.models.requests.fields,
    title: { type: "string", path: ["title"] },
  };
  definition.plans = {
    ...definition.plans,
    requestsForSelection: { ...definition.plans.requestsForSelection, fields: ["title"] },
  };
  const f = await reviewFixture(definition);
  try {
    await f.commit([
      { id: "planner:ticket/T", kind: "planner/ticket", value: { id: "T", position: "a", done: true } },
      { id: requestKey("R"), kind: "planner/review-request", value: request("R") },
    ]);
    const target = await f.prepare();
    const source = await f.prepare();
    const scoped = await f.engine.select({ binding: source.binding, plan: "ticketSubset" });
    const selected = await f.engine.select({
      binding: target.binding,
      plan: "requestsForSelection",
      args: { ticketScope: scoped.selection },
      at: scoped.at,
    });
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const values = f.engine.storage.values;
    const original = values.lease.bind(values);
    let blocked = false;
    const held = spyOn(values, "lease").mockImplementation(async (...args) => {
      const lease = await original(...args);
      if (!blocked) {
        blocked = true;
        entered.resolve();
        await release.promise;
      }
      return lease;
    });
    const projecting = f.engine.project({ selection: selected.selection }).then(
      (page) => ({ page }),
      (error: unknown) => ({ error }),
    );
    try {
      await entered.promise;
      await target.close();
      await expect(f.engine.validate({ at: scoped.at })).resolves.toBeUndefined();
      release.resolve();
      expect(await projecting).toMatchObject({ error: { code: "model_closed" } });
    } finally {
      release.resolve();
      await projecting;
      held.mockRestore();
    }
    const retained = await f.engine.select({
      binding: source.binding,
      plan: "requestsForSelection",
      args: { ticketScope: scoped.selection },
    });
    expect((await f.engine.project({ selection: retained.selection })).rows).toEqual([
      { id: requestKey("R"), fields: { title: "Review" } },
    ]);
    await source.close();
  } finally {
    await f.close();
  }
});
