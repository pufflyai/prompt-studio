import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bucketOf, openStore, Replica } from "pstdio-records";
import { createSyncSpace } from "pstdio-sync/encryption";
import type { DocumentRelay } from "pstdio-sync/relay";
import type { StateEnvelope, StateInfo } from "pstdio-sync-contracts";
import { adoptLatestState, publishLatestState } from "./latest-state";

const children: ReturnType<typeof Bun.spawn>[] = [];
const directories: string[] = [];
afterEach(async () => {
  for (const child of children.splice(0)) {
    child.kill("SIGKILL");
    await child.exited;
  }
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
});

test("killing a state uploader preserves dirty canonical pages for a later device", async () => {
  const directory = await mkdtemp(join(tmpdir(), "records-state-crash-"));
  directories.push(directory);
  const path = join(directory, "source.db");
  const schema = { "test/ticket": { indexes: [["title"]] } };
  const keys = [{ generation: 1, secret: Buffer.alloc(32, 42).toString("base64url") }];
  const input = { projectId: "project", spaceOwner: null, keys };
  const source = `
    import { bucketOf, openStore, Replica, LocalOrderer } from "pstdio-records";
    import { createSyncSpace } from "pstdio-sync/encryption";
    import { publishLatestState } from ${JSON.stringify(new URL("./latest-state.ts", import.meta.url).href)};
    const schema = ${JSON.stringify(schema)};
    const store = openStore({ path: ${JSON.stringify(path)}, schema });
    const replica = new Replica({ store, device: "device", schema });
    replica.orderer = new LocalOrderer(); replica.online = true;
    replica.saveValue("ticket", "test/ticket", { title: "old" });
    await store.durable();
    store.commit({ meta: { manifest: "previous_state_id", manifestUpTo: replica.meta().appliedSeq,
      pages: { [bucketOf("ticket", 256)]: "previous_blob_id_" }, dirty: [] } });
    replica.saveValue("ticket", "test/ticket", { title: "new" });
    await store.durable();
    const space = await createSyncSpace(${JSON.stringify(input)});
    await publishLatestState({ replica, space, documentId: await space.documentId("records-v2"),
      origin: "https://relay.fixture.test", signal: new AbortController().signal,
      relay: { blobs: { put: async () => { console.log("uploading"); await new Promise(() => {}); } } },
    }, "previous_state_id");
  `;
  const child = Bun.spawn([process.execPath, "--eval", source], {
    cwd: join(import.meta.dir, ".."),
    stdout: "pipe",
    stderr: "inherit",
  });
  children.push(child);
  const reader = child.stdout.getReader();
  const deadline = AbortSignal.timeout(10_000);
  const started = await Promise.race([
    reader.read(),
    new Promise<never>((_, reject) =>
      deadline.addEventListener("abort", () => reject(new Error("State uploader did not start")), { once: true }),
    ),
  ]);
  expect(new TextDecoder().decode(started.value)).toContain("uploading");
  child.kill("SIGKILL");
  await child.exited;
  await reader.cancel();
  const store = openStore({ path, schema });
  const replica = new Replica({ store, device: "device", schema });
  const destination = openStore({ path: join(directory, "destination.db"), schema });
  const space = await createSyncSpace(input);
  const documentId = await space.documentId("records-v2");
  const blobs = new Map<string, Uint8Array>();
  const states: StateEnvelope[] = [];
  const relay = {
    read: async () => {
      throw new Error("unexpected read");
    },
    update: async () => {
      throw new Error("unexpected update");
    },
    replace: async (state: StateEnvelope) => {
      states.push(state);
      return true;
    },
    state: async () => Buffer.from(states.at(-1)!.payload, "base64"),
    blobs: {
      put: async (id: string, bytes: Uint8Array) => {
        blobs.set(id, bytes);
      },
      get: async (id: string) => blobs.get(id)!,
    },
  } satisfies DocumentRelay;
  try {
    expect(store.meta().dirty).toContain(bucketOf("ticket", 256));
    expect(
      await publishLatestState(
        { replica, space, documentId, relay, origin: "https://relay.fixture.test", signal: deadline },
        "previous_state_id",
      ),
    ).toBe(true);
    const published = states.at(-1)!;
    const state: StateInfo = {
      ...published,
      byteLength: Buffer.from(published.payload, "base64").length,
      deviceId: "device",
      createdAt: new Date().toISOString(),
    };
    const joined = new Replica({ store: destination, device: "next-device", schema });
    await adoptLatestState(
      { replica: joined, space, documentId, relay, origin: "https://relay.fixture.test", signal: deadline },
      state,
      false,
    );
    expect(joined.store.get("ticket")?.val.title).toBe("new");
    expect(store.meta().dirty).toEqual([]);
  } finally {
    destination.close();
    store.close();
  }
}, 30_000);
