import { expect, test } from "bun:test";
import { textEdit } from "../core/text";
import type { Save } from "../core/types";
import { LocalOrderer, Replica } from "../engine/replica";
import { openStore } from "../store/store";
import { captureNativeConditions, nativeConditionConflicts, nativeConditionReadHash } from "./condition-witness";

test("the whole conditional witness preserves real ancestor/delete conflicts across canonical replacement", async () => {
  const schema = { "example/item": { text: ["/body"] } };
  const store = openStore({ path: ":memory:", schema });
  const replica = new Replica({ store, device: "local", schema });
  try {
    replica.orderer = new LocalOrderer();
    replica.save([
      {
        id: "source",
        kind: "example/item",
        set: { "/profile/name": "original" },
        text: { "/body": textEdit(undefined, "abc", 17) },
      },
      { id: "other", kind: "example/item", set: { "/flag": false } },
    ]);
    await store.durable();
    const base = replica.meta().appliedPos;
    replica.orderer = null;
    replica.applyBatches([
      {
        seq: replica.meta().appliedSeq + 1,
        device: "remote",
        counter: 1,
        saves: [
          {
            id: "changed-preconditions",
            device: "remote",
            base,
            at: 1,
            changes: [
              { id: "source", kind: "example/item", set: { "/profile": { name: "remote" } } },
              { id: "other", kind: "example/item", set: { "/flag": true } },
            ],
          },
        ],
      },
    ]);
    const save = replica.save(
      [
        {
          id: "source",
          kind: "example/item",
          set: { "/profile/name": "local" },
          text: { "/body": textEdit(replica.textState("source", "/body"), "abcX", 31) },
        },
        { id: "other", kind: "example/item", del: true },
      ],
      { conditional: true, base },
    );
    const witness = captureNativeConditions(store, save);
    const expected = [
      { id: "source", path: "/profile/name" },
      { id: "other", path: "/flag" },
    ];
    expect(nativeConditionConflicts(witness, save)).toEqual(expected);
    replica.applyBatches([
      {
        seq: replica.meta().appliedSeq + 1,
        device: "remote",
        counter: 2,
        saves: [
          {
            id: "independent",
            device: "remote",
            base,
            at: 2,
            changes: [{ id: "third", kind: "example/item", set: { "/x": 1 } }],
          },
        ],
      },
    ]);
    expect(nativeConditionReadHash(captureNativeConditions(store, save))).toBe(nativeConditionReadHash(witness));
    const pushed = Promise.withResolvers<{ counter: number; saves: Save[] }>();
    replica.orderer = { push: (counter, saves) => pushed.resolve({ counter, saves }) };
    replica.online = true;
    replica.flush();
    const assigned = await pushed.promise;
    replica.applyBatches([
      { seq: replica.meta().appliedSeq + 1, device: replica.device, counter: assigned.counter, saves: assigned.saves },
    ]);
    expect(await replica.outcome(save.id)).toEqual({ status: "refused", conflicts: expected });
    expect(store.get("source")?.val.body).toBe("abc");
    expect(store.get("other")?.deleted).toBe(false);
    store.reset({});
    expect(nativeConditionConflicts(witness, save)).toEqual(expected);
    expect(nativeConditionReadHash(captureNativeConditions(store, save))).not.toBe(nativeConditionReadHash(witness));
  } finally {
    store.close();
  }
});
