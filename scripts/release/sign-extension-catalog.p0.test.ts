import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalogCommand } from "./sign-extension-catalog";

test("operator key generation, rotation overlap and revocation work with the runtime verifier", () => {
  const root = mkdtempSync(join(tmpdir(), "catalog-operator-"));
  const path = (file: string) => join(root, file);
  const url = "https://example.test/catalog";
  try {
    writeFileSync(
      path("payload"),
      JSON.stringify({
        catalogId: "operator",
        version: 2,
        sequence: 1,
        issuedAt: "2020-01-01T00:00:00Z",
        expiresAt: "2099-01-01T00:00:00Z",
        extensions: [],
      }),
    );
    const keys = ["previous", "next"].map((id) => {
      catalogCommand(["keygen", path(id), path(id + ".pub")]);
      if (process.platform !== "win32") expect(statSync(path(id)).mode & 0o777).toBe(0o600);
      expect(() => catalogCommand(["keygen", path(id), path(id + ".pub")])).toThrow();
      catalogCommand(["sign", id, path(id), path("payload"), path(id + ".json")]);
      return { id, publicKeyPem: readFileSync(path(id + ".pub"), "utf8") };
    });
    const trust = (active: typeof keys) =>
      writeFileSync(
        path("trust"),
        JSON.stringify({ version: 1, catalogs: [{ catalogId: "operator", url, keys: active }] }),
      );
    const verify = (id: string) => catalogCommand(["verify", path("trust"), url, path(id + ".json")]);
    trust(keys);
    verify("previous");
    verify("next");
    trust(keys.slice(1));
    expect(() => verify("previous")).toThrow();
    verify("next");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("sign accepts a 5 MiB envelope and rejects one additional byte before creating the output", () => {
  const dir = mkdtempSync(join(tmpdir(), "catalog-signing-size-"));
  const path = (name: string) => join(dir, name);
  try {
    catalogCommand(["keygen", path("private"), path("public")]);
    const limit = 5 * 1024 * 1024;
    const signature = Buffer.alloc(64).toString("base64");
    const prefix = "operator";
    const available = limit - Buffer.byteLength(JSON.stringify({ version: 1, keyId: prefix, payload: "", signature }));
    // Base64 grows in four-byte groups. Align the key ID to put the serialized envelope exactly at the limit.
    const keyId = prefix + "x".repeat(available % 4);
    const payloadBytes = 3 * Math.floor(available / 4);
    const payload = JSON.stringify({
      version: 2,
      catalogId: "publisher",
      sequence: 1,
      issuedAt: "2020-01-01T00:00:00Z",
      expiresAt: "2099-01-01T00:00:00Z",
      extensions: [],
    });
    writeFileSync(path("payload"), payload.padEnd(payloadBytes));
    catalogCommand(["sign", keyId, path("private"), path("payload"), path("at-limit")]);
    expect(statSync(path("at-limit")).size).toBe(limit);
    const url = "https://example.test/catalog";
    writeFileSync(
      path("trust"),
      JSON.stringify({
        version: 1,
        catalogs: [
          { url, catalogId: "publisher", keys: [{ id: keyId, publicKeyPem: readFileSync(path("public"), "utf8") }] },
        ],
      }),
    );
    catalogCommand(["verify", path("trust"), url, path("at-limit")]);
    expect(() => catalogCommand(["sign", keyId + "x", path("private"), path("payload"), path("oversized")])).toThrow(
      "envelope size limit",
    );
    expect(existsSync(path("oversized"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
