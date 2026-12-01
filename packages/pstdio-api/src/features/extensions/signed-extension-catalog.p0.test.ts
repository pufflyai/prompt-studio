import { afterEach, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadExtensionCatalog } from "./extension-catalog";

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
