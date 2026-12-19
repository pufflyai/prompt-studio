import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { acceptPreparedRevision, prepareExtensionRevision, stopExtensionPreparation } from "pstdio-extensions";
import { registrySourceRef } from "pstdio-extensions/distribution";
import { approvalIdentity, effectiveGrant, prepareGrant } from "./credential-scope";
import { environmentCredentials, systemCredentials } from "./credentials";
import type { ProcessEnvironmentGrant } from "./grant-file";
import { createProcessEnvironmentPermissions } from "./permissions";

test("verified updates keep saved credentials without promoting environment access or accepting stale callers", async () => {
  const root = await mkdtemp(join(tmpdir(), "verified-credentials-"));
  const sourcePath = join(root, "agent");
  const registry = "https://registry.example.test";
  const project = "project";
  const id = "acme.agent";
  const stored = new Map<string, string>();
  const install = async (version: string, names: string[], origin: string | null = registry) => {
    const manifest = {
      name: "agent",
      publisher: "acme",
      version,
      main: "extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      pstdio: { processEnvironment: names },
    };
    await writeFile(join(sourcePath, "package.json"), JSON.stringify(manifest));
    await writeFile(join(sourcePath, "extension.ts"), "export default {};");
    const revision = await prepareExtensionRevision(sourcePath, { extensionApiMode: legacyExtensionApi });
    const ref = registrySourceRef({ registry: origin ?? registry, id, version });
    await acceptPreparedRevision(sourcePath, {
      ...revision,
      verifiedInstall: origin ? { sourcePath, ref } : undefined,
    });
    return {
      extension_id: id,
      source_path: sourcePath,
      source_hash: revision.sourceHash,
      source_kind: "registry",
      source_ref: ref,
      manifest_json: manifest,
    };
  };
  try {
    await mkdir(sourcePath);
    const original = await install("1.0.0", ["TOKEN", "OTHER", "ENV"]);
    let current = original;
    const create = () =>
      createProcessEnvironmentPermissions({
        path: join(root, "grants.json"),
        releaseRegistry: registry,
        findSource: async () => current,
        secrets: {
          get: async (name) => stored.get(name) ?? null,
          set: async (name, value) => {
            stored.set(name, value);
          },
          delete: async (name) => stored.delete(name),
        },
      });
    const first = create();
    const { sourceIdentity } = await first.read(project, id);
    const local = { ...original, source_kind: "local_path" };
    current = local;
    await expect(
      first.grant(project, id, { sourceIdentity, names: ["TOKEN"], credentials: { TOKEN: "stale" } }),
    ).rejects.toThrow("source changed");
    const localIdentity = (await first.read(project, id)).sourceIdentity;
    await first.grant(project, id, {
      sourceIdentity: localIdentity,
      names: ["TOKEN"],
      credentials: { TOKEN: "local" },
    });
    current = original;
    await expect(
      first.grant(project, id, { sourceIdentity: localIdentity, names: ["OTHER"], credentials: { OTHER: "stale" } }),
    ).rejects.toThrow("source changed");
    expect(await first.read(project, id)).toMatchObject({ stale: true, granted: [] });
    await first.grant(project, id, { sourceIdentity, names: ["OTHER"], credentials: { OTHER: "verified" } });
    expect([...stored.values()]).toEqual(["verified"]);
    await expect(first.authorize(project, local, ["OTHER"])).rejects.toThrow("not granted");
    await expect(first.grantedNames(project, local)).rejects.toMatchObject({
      code: "process_environment_source_changed",
    });
    await first.revoke(project, id);
    await first.grant(project, id, {
      sourceIdentity,
      names: ["TOKEN", "OTHER", "ENV"],
      credentials: { TOKEN: "one", OTHER: "two" },
    });
    current = await install("1.1.0", ["ENV", "OTHER", "TOKEN"]);
    const permissions = create();
    const read = () => permissions.read(project, id);
    const token = () => permissions.authorize(project, current, ["TOKEN"]);
    const updated = await read();
    expect(updated).toMatchObject({ granted: ["TOKEN", "OTHER"], storedNames: ["TOKEN", "OTHER"], stale: false });
    expect(updated.sourceIdentity).not.toBe(sourceIdentity);
    expect(await permissions.grantedNames(project, current)).toEqual(["TOKEN", "OTHER"]);
    await expect(permissions.authorize(project, original, ["TOKEN"])).rejects.toThrow("not granted");
    await expect(permissions.authorize(project, current, ["ENV"])).rejects.toThrow("not granted");
    await expect(permissions.grant(project, id, { sourceIdentity, names: ["TOKEN"] })).rejects.toThrow(
      "source changed",
    );
    const lease = await token();
    expect(await lease.readCredentials()).toEqual({ TOKEN: "one" });
    let stopped = false;
    lease.start(() => ({
      value: undefined,
      stop: async () => {
        stopped = true;
      },
    }));
    await permissions.grant(project, id, {
      sourceIdentity: updated.sourceIdentity,
      names: ["OTHER"],
      credentials: { OTHER: "new" },
    });
    expect(stopped).toBe(false);
    lease.release();
    expect([...stored.values()].sort()).toEqual(["new", "one"]);
    current = await install("1.2.0", ["TOKEN", "OTHER", "ENV", "EXTRA"]);
    expect(await read()).toMatchObject({ stale: true, granted: [] });
    await expect(token()).rejects.toThrow("not granted");
    await permissions.grant(project, id, { sourceIdentity: (await read()).sourceIdentity, names: ["TOKEN"] });
    expect([...stored.values()]).toEqual(["one"]);
    current = await install("1.3.0", ["TOKEN", "OTHER", "ENV", "EXTRA"]);
    const again = await token();
    expect(await again.readCredentials()).toEqual({ TOKEN: "one" });
    again.release();
    const old = await token();
    const verified = current;
    current = { ...current, source_kind: "local_path" };
    await expect(old.readCredentials()).rejects.toMatchObject({ code: "process_environment_source_changed" });
    await expect(token()).rejects.toThrow("not granted");
    current = { ...verified, source_hash: "unverified" };
    await expect(token()).rejects.toThrow("not granted");
    current = await install("1.4.0", ["TOKEN", "OTHER", "ENV", "EXTRA"], null);
    await expect(token()).rejects.toThrow("not granted");
    current = await install("1.5.0", ["TOKEN", "OTHER", "ENV", "EXTRA"], "https://other.example.test");
    await expect(token()).rejects.toThrow("not granted");
    await permissions.revoke(project, id);
    expect(stored.size).toBe(0);
  } finally {
    await stopExtensionPreparation();
    await rm(root, { recursive: true, force: true });
  }
}, 15_000);

test("replacing legacy credentials separately makes only the replaced names available across updates", async () => {
  const source = {
    extension_id: "acme.agent",
    source_path: "/agent",
    source_hash: "v1",
    source_kind: "registry",
    origin: "verified",
    manifest_json: { pstdio: { processEnvironment: ["BOT", "APP"] } },
  };
  const names = ["BOT", "APP"];
  const legacy = {
    projectId: "p",
    extensionId: source.extension_id,
    names,
    grantedAt: "now",
    sourceIdentity: createHash("sha256")
      .update(JSON.stringify([source.source_path, source.source_hash]))
      .digest("hex"),
    secretRefs: { BOT: crypto.randomUUID(), APP: crypto.randomUUID() },
  };
  const rotate = (previous: ProcessEnvironmentGrant, name: string) => {
    const next: ProcessEnvironmentGrant = {
      projectId: "p",
      extensionId: source.extension_id,
      grantedAt: "now",
      sourceIdentity: approvalIdentity(source),
      names: [name],
    };
    prepareGrant(source, previous, next, { [name]: "new" });
    environmentCredentials("test", systemCredentials).plan(previous, next, { [name]: "new" });
    return next;
  };
  const updated = { ...source, source_hash: "v2" };
  const bot = rotate(legacy, "BOT");
  expect(effectiveGrant(source, bot)?.names).toEqual(names);
  expect(effectiveGrant(updated, bot)?.names).toEqual(["BOT"]);
  expect(Object.keys(effectiveGrant(updated, bot)?.secretRefs ?? {})).toEqual(["BOT"]);
  const both = rotate(bot, "APP");
  expect(effectiveGrant(updated, both)?.names).toEqual(names);
});
