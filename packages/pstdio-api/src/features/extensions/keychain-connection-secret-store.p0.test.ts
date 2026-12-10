import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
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
  test("probes and round-trips a 6KB Unicode secret with verified chunks and home isolation", async () => {
    const backend = provider();
    const firstRoot = await root();
    const first = await createConnectionSecretStore({ storageRoot: firstRoot, experimental: true, provider: backend.api });
    const value = "雪🔐".repeat(900);
    const ref = await first.set(value);
    expect(await first.get(ref)).toBe(value);
    expect(await first.status?.()).toEqual({ mode: "keychain" });
    expect(backend.writes.every((write) => write.persist === "local")).toBe(true);
    expect([...backend.entries.keys()].some((key) => key.includes("probe:"))).toBe(false);
    const reopened = await createConnectionSecretStore({ storageRoot: firstRoot, experimental: true, provider: backend.api });
    expect(await reopened.get(ref)).toBe(value);
    const second = await createConnectionSecretStore({ storageRoot: await root(), experimental: true, provider: backend.api });
    expect(await second.get(ref)).toBeNull();
    await second.set("other-home", ref);
    await first.delete(ref);
    expect(await first.get(ref)).toBeNull();
    expect(await second.get(ref)).toBe("other-home");
    expect(await first.listRefs()).toEqual([]);
  });

  test("refuses damaged or missing chunks instead of exposing a partial secret", async () => {
    const backend = provider();
    const store = await createConnectionSecretStore({ storageRoot: await root(), experimental: true, provider: backend.api });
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
    if (process.platform !== "win32") expect((await stat(join(path, "extension-connection-secrets", `${ref}.secret`))).mode & 0o777).toBe(0o600);
    expect(backend.entries.size).toBe(0);
  });

  test("leaves file secrets intact until keychain readback succeeds and can retry migration", async () => {
    const path = await root();
    const file = createFileConnectionSecretStore(path);
    const ref = await file.set("migrate-canary".repeat(600));
    const backend = provider();
    const read = backend.api.get;
    backend.api.get = async (input) => input.name.includes(ref) ? null : read(input);
    await expect(createConnectionSecretStore({ storageRoot: path, experimental: true, provider: backend.api })).rejects.toThrow("Secret damaged");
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
    const released = await createConnectionSecretStore({ storageRoot: await root(), experimental: false, provider: backend.api });
    expect(await released.status?.()).toBeUndefined();
    const development = await createConnectionSecretStore({ storageRoot: await root(), experimental: true, signedRuntime: false, provider: backend.api });
    expect(await development.status?.()).toEqual({ mode: "file", reason: "unsigned_runtime" });
    expect(backend.writes).toEqual([]);
  });
});
