import { afterEach, describe, expect, test } from "bun:test";
import { copyFile, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileConnectionSecretStore } from "./connection-secret-store";
import { createConnectionSecretStore } from "./default-connection-secret-store";
import type { KeychainProvider } from "./keychain-connection-secret-store";

const roots: string[] = [];
const root = async () => {
  const path = await mkdtemp(join(tmpdir(), "pstdio-keychain-"));
  roots.push(path);
  return path;
};
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { force: true, recursive: true })));
});

const provider = () => {
  const entries = new Map<string, string>();
  const writes: { service: string; name: string; value: string; persist?: "local" | "enterprise" }[] = [];
  const key = (input: { service: string; name: string }) => JSON.stringify([input.service, input.name]);
  const api: KeychainProvider = {
    get: async (input) => entries.get(key(input)) ?? null,
    set: async (input) => {
      if (Buffer.byteLength(input.value) > 2560) throw new Error("Credential exceeds Windows limit");
      writes.push(input);
      entries.set(key(input), input.value);
    },
    delete: async (input) => entries.delete(key(input)),
  };
  return { api, entries, writes };
};

describe("keychain connection credentials", () => {
  test("a partially failed refresh leaves every file credential readable until migration completes", async () => {
    const backend = provider();
    const read = backend.api.get;
    backend.api.get = async () => null;
    const path = await root();
    const store = await createConnectionSecretStore({ storageRoot: path, experimental: true, provider: backend.api });
    const first = await store.set("first-migration-canary");
    const second = await store.set("second-migration-canary");
    backend.api.get = read;
    const write = backend.api.set;
    const attempted = new Set<string>();
    backend.api.set = async (input) => {
      if (input.name.includes("#")) {
        attempted.add(input.name.split(":")[1]!.split("#")[0]!);
        if (attempted.size === 2) throw new Error("migration interrupted");
      }
      await write(input);
    };
    await expect(store.refresh!()).rejects.toThrow("migration interrupted");
    expect(await store.get(first)).toBe("first-migration-canary");
    expect(await store.get(second)).toBe("second-migration-canary");
    backend.api.set = write;
    await store.refresh?.();
    expect(await store.get(first)).toBe("first-migration-canary");
    expect(await store.get(second)).toBe("second-migration-canary");
    expect(await createFileConnectionSecretStore(path).listRefs()).toEqual([]);
  });
  test("round-trips an empty credential when the platform treats empty writes as deletion", async () => {
    const backend = provider();
    const write = backend.api.set;
    backend.api.set = async (input) => {
      if (input.value === "") {
        await backend.api.delete(input);
        return;
      }
      await write(input);
    };
    const store = await createConnectionSecretStore({
      storageRoot: await root(),
      experimental: true,
      provider: backend.api,
    });
    const ref = await store.set("");
    expect(await store.get(ref)).toBe("");
    await store.delete(ref);
    expect(await store.get(ref)).toBeNull();
  });
  test("a copied home cannot read the original home's keychain credentials", async () => {
    const backend = provider();
    const firstRoot = await root();
    const first = await createConnectionSecretStore({
      storageRoot: firstRoot,
      experimental: true,
      provider: backend.api,
    });
    const ref = await first.set("source-home-canary");
    const copiedRoot = await root();
    await copyFile(
      join(firstRoot, "connection-secret-keychain.json"),
      join(copiedRoot, "connection-secret-keychain.json"),
    );
    const copied = await createConnectionSecretStore({
      storageRoot: copiedRoot,
      experimental: true,
      provider: backend.api,
    });
    expect(await copied.get(ref)).toBeNull();
    expect(await copied.listRefs()).toEqual([]);
    expect(await first.get(ref)).toBe("source-home-canary");
  });

  test("reconciliation removes unpublished chunks while preserving the previous verified value", async () => {
    const backend = provider();
    const store = await createConnectionSecretStore({
      storageRoot: await root(),
      experimental: true,
      provider: backend.api,
    });
    const ref = await store.set("original-secret");
    const entriesBefore = new Map(backend.entries);
    const write = backend.api.set;
    backend.api.set = async (input) => {
      await write(input);
      if (input.name.includes("#")) throw new Error("keychain write interrupted");
    };
    await expect(store.set("replacement".repeat(800), ref)).rejects.toThrow("interrupted");
    backend.api.set = write;
    expect(await store.get(ref)).toBe("original-secret");
    expect(await store.listRefs()).toEqual([ref]);
    expect(backend.entries).toEqual(entriesBefore);
  });

  test("opening connections can retry the probe and migrate a file fallback", async () => {
    const backend = provider();
    const read = backend.api.get;
    backend.api.get = async () => null;
    const path = await root();
    let notices = 0;
    const store = await createConnectionSecretStore({
      storageRoot: path,
      experimental: true,
      provider: backend.api,
      onFallback: () => {
        notices++;
      },
    });
    const ref = await store.set("unlock-canary");
    await store.refresh?.();
    expect(notices).toBe(1);
    backend.api.get = read;
    await store.refresh?.();
    expect(await store.status?.()).toEqual({ mode: "keychain" });
    expect(await store.get(ref)).toBe("unlock-canary");
    expect(await createFileConnectionSecretStore(path).get(ref)).toBeNull();
  });
  test("probes and round-trips a 6KB Unicode secret with verified chunks and home isolation", async () => {
    const backend = provider();
    const firstRoot = await root();
    const first = await createConnectionSecretStore({
      storageRoot: firstRoot,
      experimental: true,
      provider: backend.api,
    });
    const value = "雪🔐".repeat(900);
    const ref = await first.set(value);
    expect(await first.get(ref)).toBe(value);
    expect(await first.status?.()).toEqual({ mode: "keychain" });
    expect(backend.writes.every((write) => write.persist === "local")).toBe(true);
    expect([...backend.entries.keys()].some((key) => key.includes("probe:"))).toBe(false);
    const reopened = await createConnectionSecretStore({
      storageRoot: firstRoot,
      experimental: true,
      provider: backend.api,
    });
    expect(await reopened.get(ref)).toBe(value);
    const second = await createConnectionSecretStore({
      storageRoot: await root(),
      experimental: true,
      provider: backend.api,
    });
    expect(await second.get(ref)).toBeNull();
    await second.set("other-home", ref);
    await first.delete(ref);
    expect(await first.get(ref)).toBeNull();
    expect(await second.get(ref)).toBe("other-home");
    expect(await first.listRefs()).toEqual([]);
  });

  test("refuses damaged or missing chunks instead of exposing a partial secret", async () => {
    const backend = provider();
    const store = await createConnectionSecretStore({
      storageRoot: await root(),
      experimental: true,
      provider: backend.api,
    });
    const ref = await store.set("secret".repeat(1100));
    const chunk = [...backend.entries.keys()].find((key) => key.includes(`${ref}#`))!;
    backend.entries.set(chunk, "damaged");
    await expect(store.get(ref)).rejects.toThrow("Secret damaged");
    await store.delete(ref);
    expect(await store.listRefs()).toEqual([]);
  });

  test("reports a mode-0600 file fallback when keychain readback fails", async () => {
    const path = await root();
    const backend = provider();
    backend.api.get = async () => null;
    const store = await createConnectionSecretStore({ storageRoot: path, experimental: true, provider: backend.api });
    expect(await store.status?.()).toEqual({ mode: "file", reason: "keychain_unavailable" });
    const ref = await store.set("fallback-canary");
    expect(await store.get(ref)).toBe("fallback-canary");
    if (process.platform !== "win32")
      expect((await stat(join(path, "extension-connection-secrets", `${ref}.secret`))).mode & 0o777).toBe(0o600);
    expect(backend.entries.size).toBe(0);
  });

  test("leaves file secrets intact until keychain readback succeeds and can retry migration", async () => {
    const path = await root();
    const file = createFileConnectionSecretStore(path);
    const ref = await file.set("migrate-canary".repeat(600));
    const backend = provider();
    const read = backend.api.get;
    backend.api.get = async (input) => (input.name.includes(ref) ? null : read(input));
    await expect(
      createConnectionSecretStore({ storageRoot: path, experimental: true, provider: backend.api }),
    ).rejects.toThrow("Secret damaged");
    expect(await file.get(ref)).toBe("migrate-canary".repeat(600));
    backend.api.get = read;
    const store = await createConnectionSecretStore({ storageRoot: path, experimental: true, provider: backend.api });
    expect(await store.get(ref)).toBe("migrate-canary".repeat(600));
    expect(await file.get(ref)).toBeNull();
    const metadata = await readFile(join(path, "connection-secret-keychain.json"), "utf8");
    expect(metadata).not.toContain("migrate-canary");
  });

  test("unsigned development and default runtime never contact the OS keychain", async () => {
    const backend = provider();
    const released = await createConnectionSecretStore({
      storageRoot: await root(),
      experimental: false,
      provider: backend.api,
    });
    expect(await released.status?.()).toBeUndefined();
    const development = await createConnectionSecretStore({
      storageRoot: await root(),
      experimental: true,
      signedRuntime: false,
      provider: backend.api,
    });
    expect(await development.status?.()).toEqual({ mode: "file", reason: "unsigned_runtime" });
    expect(backend.writes).toEqual([]);
  });
});

test("the app migrates only referenced credentials and retries damaged readback per file", async () => {
  const path = await root();
  const backend = provider();
  const file = createFileConnectionSecretStore(path);
  const first = await file.set("first-secret");
  const second = await file.set("second-secret");
  const orphan = await file.set("orphan-secret");
  const read = backend.api.get;
  backend.api.get = async (input) => (input.name.includes(second) ? null : read(input));
  const notices: string[] = [];
  const options = {
    storageRoot: path,
    experimental: true,
    provider: backend.api,
    isReferenced: async (ref: string) => ref !== orphan,
    onFallback: (reason: string) => notices.push(reason),
  };
  const store = await createConnectionSecretStore(options);
  expect(await file.get(first)).toBeNull();
  expect(await store.get(first)).toBe("first-secret");
  expect(await file.get(second)).toBe("second-secret");
  expect(await store.get(second)).toBe("second-secret");
  expect(notices).toEqual(["keychain_unavailable"]);
  expect(await file.get(orphan)).toBe("orphan-secret");
  expect((await store.listRefs()).sort()).toEqual([first, second, orphan].sort());
  expect(backend.writes.some(({ name }) => name.includes(orphan))).toBe(false);
  await store.set("changed", second);
  backend.api.get = read;
  await store.refresh?.();
  expect(await store.status?.()).toEqual({ mode: "keychain" });
  expect(await file.listRefs()).toEqual([orphan]);
  const reopened = await createConnectionSecretStore(options);
  expect(await reopened.get(first)).toBe("first-secret");
  expect(await reopened.get(second)).toBe("changed");
  await reopened.delete(orphan);
  expect(await file.listRefs()).toEqual([]);
  expect(backend.writes.some(({ name }) => name.includes(orphan))).toBe(false);
});
