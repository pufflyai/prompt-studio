import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConnectionSecretStore } from "../../packages/pstdio-api/src/features/extensions/default-connection-secret-store";

// Invoke only from isolated platform CI: never ask for access to a developer's real keychain.
if (process.env.CI !== "true") throw new Error("Keychain platform smoke requires isolated CI.");
const expected = process.argv[2];
if (expected !== "keychain" && expected !== "file") throw new Error("Pass the expected keychain or file mode.");
const storageRoot = await mkdtemp(join(tmpdir(), "pstdio-keychain-smoke-"));
let store: Awaited<ReturnType<typeof createConnectionSecretStore>> | undefined;
const refs: string[] = [];
try {
  store = await createConnectionSecretStore({ storageRoot, experimental: true, signedRuntime: true, env: {} });
  assert.equal((await store.status?.())?.mode, expected);
  const value = "雪🔐".repeat(900);
  const ref = await store.set(value);
  refs.push(ref);
  assert.equal(await store.get(ref), value);
  const reopened = await createConnectionSecretStore({ storageRoot, experimental: true, signedRuntime: true, env: {} });
  assert.equal(await reopened.get(ref), value);
  await reopened.delete(ref);
  assert.equal(await reopened.get(ref), null);
  assert.deepEqual(await reopened.listRefs(), []);
  console.log(
    JSON.stringify({ platform: process.platform, mode: expected, bytes: Buffer.byteLength(value), status: "passed" }),
  );
} finally {
  for (const ref of refs) await store?.delete(ref);
  await rm(storageRoot, { recursive: true, force: true });
}
