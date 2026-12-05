import { afterEach, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { registrySourceRef } from "pstdio-extensions/distribution";
import { createExtensionUpgradeService } from "../../services/extension-upgrade-service";
import { loadExtensionCatalog } from "./extension-catalog";
import type { InstallExtensionSourceInput } from "./install-extension-source";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const fixture = () => {
  const home = mkdtempSync(join(tmpdir(), "signed-catalog-"));
  roots.push(home);
  const url = "https://example.test/catalog";
  const path = join(home, "trust.json");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const trust = (active: boolean) =>
    writeFileSync(
      path,
      JSON.stringify({
        version: 1,
        catalogs: [
          {
            catalogId: "catalog",
            url,
            keys: active ? [{ id: "operator", publicKeyPem: publicKey.export({ type: "spki", format: "pem" }) }] : [],
          },
        ],
      }),
    );
  trust(true);
  const envelope = (sequence: number, overrides = {}) => {
    const payload = Buffer.from(
      JSON.stringify({
        version: 2,
        catalogId: "catalog",
        sequence,
        issuedAt: "2020-01-01T00:00:00Z",
        expiresAt: "2099-01-01T00:00:00Z",
        extensions: [],
        ...overrides,
      }),
    );
    return {
      version: 1,
      keyId: "operator",
      payload: payload.toString("base64"),
      signature: sign(
        null,
        Buffer.concat([Buffer.from("pstdio-extension-catalog-v1\n"), payload]),
        privateKey,
      ).toString("base64"),
    };
  };
  const load = (body: unknown, status = 200) =>
    loadExtensionCatalog({
      pstdioHome: home,
      env: { PSTDIO_SIGNED_EXTENSION_CATALOG: url, PSTDIO_EXTENSION_CATALOG_TRUST_FILE: path },
      signedFetch: async () => Response.json(body, { status }),
    });
  return { load, envelope, trust };
};

test("signed catalogs authenticate fresh and offline content against current operator trust", async () => {
  const { load, envelope, trust } = fixture();
  expect((await load(envelope(2))).extensions).toEqual([]);
  expect((await load(null, 503)).extensions).toEqual([]);
  await expect(load({ ...envelope(3), signature: envelope(1).signature })).rejects.toThrow();
  await expect(load(null, 404)).rejects.toThrow();
  await expect(load(envelope(1))).rejects.toThrow();
  await expect(load(envelope(2, { expiresAt: "2098-01-01T00:00:00Z" }))).rejects.toThrow();
  await expect(load(envelope(3, { expiresAt: "2020-01-02T00:00:00Z" }))).rejects.toThrow();
  await expect(load(envelope(3, { catalogId: "other" }))).rejects.toThrow();
  trust(false);
  await expect(load(null, 503)).rejects.toThrow();
});

test("a verified Git pin replaces only the matching host registry package on an explicit upgrade", async () => {
  const { envelope, load } = fixture();
  const pin = "a".repeat(40);
  const entry = {
    extensionId: "acme.notes",
    installName: "notes",
    displayName: "Notes",
    description: "",
    default: false,
    origin: { kind: "git" as const, url: "https://example.test/notes", path: "extensions/notes", ref: pin },
  };
  const signed = await load(envelope(1, { extensions: [entry] }));
  const requests: string[] = [];
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      requests.push(new URL(request.url).pathname);
      return Response.json({
        versions: [
          {
            id: entry.extensionId,
            version: "1.1.0",
            enginesPstdio: "^" + EXTENSION_API_VERSION,
            sha256: pin.padEnd(64, "0"),
            withdrawn: false,
          },
        ],
      });
    },
  });
  try {
    const source = {
      id: "installed",
      install_name: "personal-notes",
      extension_id: entry.extensionId,
      source_kind: "registry",
      source_path: "/fixture/notes",
      version: "1.0.0",
      source_ref: registrySourceRef({ registry: registry.url.origin, id: entry.extensionId, version: "1.0.0" }),
    };
    let observed: InstallExtensionSourceInput | undefined;
    const serviceFor = (catalog: typeof signed) =>
      createExtensionUpgradeService({
        catalog,
        release: { source: "registry", ref: "psx:" + registry.url.origin },
        workspaceService: { getDefault: async () => null },
        extensionService: {
          getProjectExtensionInstance: async () => ({ instance: { enabled: true }, installedSource: source }),
          assertInstalledSourceChoice: async () => {},
        } as never,
        installExtensionSource: async (input) => {
          observed = input;
          throw new Error("Recorded install");
        },
      });
    let service = serviceFor(signed);
    expect(await service.canUpgrade(source)).toBe(true);
    await expect(service.upgrade("project", "instance")).rejects.toThrow("Recorded install");
    expect(observed).toMatchObject({
      installName: "personal-notes",
      expectedIdentity: entry.extensionId,
      ref: pin,
      originSource: { kind: "release", origin: entry.origin },
      upgradeBase: { path: source.source_path, ref: source.source_ref },
    });
    expect(observed).not.toHaveProperty("registrySource");
    expect(requests).toEqual([]);

    // A different registry remains authoritative even if it serves the same package ID.
    source.source_ref = registrySourceRef({
      registry: registry.url.origin + "/independent",
      id: entry.extensionId,
      version: "1.0.0",
    });
    expect(await service.canUpgrade(source)).toBe(true);
    await expect(service.upgrade("project", "instance")).rejects.toThrow("Recorded install");
    expect(observed?.registrySource).toMatchObject({
      url: registry.url.origin + "/independent",
      id: entry.extensionId,
    });

    source.source_ref = registrySourceRef({ registry: registry.url.origin, id: entry.extensionId, version: "1.0.0" });
    service = serviceFor({ version: 1, extensions: [entry] });
    await expect(service.upgrade("project", "instance")).rejects.toThrow("Recorded install");
    expect(observed?.registrySource).toMatchObject({ url: registry.url.origin, id: entry.extensionId });

    source.source_kind = "git";
    source.source_ref = "https://other.example.test/notes@" + pin + "#notes";
    expect(await serviceFor(signed).canUpgrade(source)).toBe(false);

    // A name-only Git entry still selects its signed commit, even on a registry-based host.
    const nameOnly = await load(envelope(2, { extensions: [{ ...entry, extensionId: undefined }] }));
    // A user-selected alias keeps the recorded Git origin across upgrades.
    source.source_ref = entry.origin.url + "@" + "b".repeat(40) + "#" + entry.origin.path;
    await expect(serviceFor(nameOnly).upgrade("project", "instance")).rejects.toThrow("Recorded install");
    expect(observed).toMatchObject({ installName: "personal-notes", ref: pin, expectedIdentity: entry.extensionId });
    source.source_ref = entry.origin.url + "@" + pin + "#" + entry.origin.path;
    expect(await serviceFor(nameOnly).canUpgrade(source)).toBe(false);
  } finally {
    await registry.stop(true);
  }
});

test("ambiguous signed Git origins and uncatalogued Git sources on registry hosts cannot upgrade", async () => {
  const { envelope, load } = fixture();
  const origin = { kind: "git", url: "https://example.test/notes", path: "extensions/notes", ref: "a".repeat(40) };
  const entry = { installName: "notes", displayName: "Notes", description: "", default: false, origin };
  const catalog = await load(envelope(1, { extensions: [entry, { ...entry, installName: "other-notes" }] }));
  const source = {
    install_name: "my-notes",
    extension_id: "acme.notes",
    source_kind: "git",
    source_ref: origin.url + "@" + "b".repeat(40) + "#" + origin.path,
  };
  const service = (release: Parameters<typeof createExtensionUpgradeService>[0]["release"]) =>
    createExtensionUpgradeService({
      catalog,
      release,
      extensionService: {} as never,
      workspaceService: { getDefault: async () => null },
      resolveReleaseCommit: async () => {
        throw new Error("Cannot resolve host ref");
      },
    });
  expect(await service({ source: "git", ref: "stable" }).canUpgrade(source)).toBe(false);
  source.source_ref = "https://independent.example.test/custom@" + "b".repeat(40) + "#custom";
  expect(await service({ source: "registry", ref: "psx:https://registry.example.test" }).canUpgrade(source)).toBe(
    false,
  );
});
