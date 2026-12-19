import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Change, LocalOrderer, type NativeMutationRequest, openStore, Replica } from "pstdio-records";
import { serializeRecordWork } from "./lifecycle";
import { LocalObservations } from "./local-observations";
import { createRecordNativeFinalizer } from "./native-finalizer";

const fixture = async () => {
  const home = await mkdtemp(join(tmpdir(), "records-native-finalizer-"));
  const schema = { "example/note": {} };
  const store = openStore({ path: join(home, "records.db"), schema });
  const replica = new Replica({ store, device: "device", schema });
  replica.orderer = new LocalOrderer();
  replica.save([
    { id: "example:a", kind: "example/note", set: { "/title": "before" } },
    { id: "example:b", kind: "example/note", set: { "/status": "open" } },
  ]);
  await store.durable();
  replica.orderer = null;
  store.commit({ meta: { joined: true } });
  const local = new LocalObservations();
  const controller = new AbortController();
  const locks = new Map<string, Promise<void>>();
  const key = "p\0project-space\0example\0commit";
  const request: NativeMutationRequest = {
    operation: "submit",
    binding: {
      projectId: "p",
      spaceKey: "project-space",
      ownerId: "example",
      itemId: "a",
      kind: "example/note",
      path: "/body",
      lifetime: "field",
    },
    admission: { signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted() },
    recordIds: ["example:a", "example:b"],
  };
  const checked: string[][] = [];
  const finalize = createRecordNativeFinalizer({
    handle: { store, local },
    serial: (_request, run) => serializeRecordWork(locks, key, run),
    assertCurrent: () => controller.signal.throwIfAborted(),
    validateChanges: (_request, changes) => checked.push(changes.map((change) => change.id)),
  });
  return {
    store,
    replica,
    local,
    controller,
    request,
    finalize,
    checked,
    block: (run: () => Promise<void>) => serializeRecordWork(locks, key, run),
    async close() {
      try {
        await store.durable();
      } finally {
        store.close();
        await rm(home, { recursive: true, force: true });
      }
    },
  };
};

test("Native finalization journals the actual pending mixed record changes before source withdrawal is exposed", async () => {
  const f = await fixture();
  try {
    const observed = f.local.snapshot();
    const changes: Change[] = [
      { id: "example:a", kind: "example/note", set: { "/title": "after" } },
      { id: "example:b", kind: "example/note", set: { "/status": "done" } },
    ];
    const reason = new Error("Source withdrawn after mutation");
    const result = await f.finalize(f.request, (guard) => {
      guard.assertCurrent();
      guard.validateChanges(changes);
      const save = f.replica.save(changes);
      f.controller.abort(reason);
      return { value: save.id, visibleChanges: save.changes };
    });
    expect(result.value).toBeTruthy();
    expect(f.store.get("example:a")?.val.title).toBe("after");
    expect(f.store.get("example:b")?.val.status).toBe("done");
    expect(f.local.conflicts(observed, changes)).toEqual([
      { id: "example:a", path: "/title" },
      { id: "example:b", path: "/status" },
    ]);
    expect(f.checked).toEqual([["example:a", "example:b"]]);
    expect(f.controller.signal.reason).toBe(reason);
  } finally {
    await f.close();
  }
});

test("Native finalization joins the existing commit lane and checks source cancellation before entering", async () => {
  const f = await fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const held = f.block(async () => {
    entered.resolve();
    await release.promise;
  });
  let mutated = false;
  let settled = false;
  try {
    await entered.promise;
    const pending = f.finalize(f.request, () => {
      mutated = true;
      return { value: null, visibleChanges: [] };
    });
    const result = pending
      .catch((error: unknown) => error)
      .finally(() => {
        settled = true;
      });
    const reason = new Error("Source withdrawn while commit queued");
    f.controller.abort(reason);
    await Bun.sleep(0);
    expect(settled).toBe(false);
    release.resolve();
    expect(await result).toBe(reason);
    expect(mutated).toBe(false);
    expect(f.store.get("example:a")?.val.title).toBe("before");
  } finally {
    release.resolve();
    await held;
    await f.close();
  }
});
