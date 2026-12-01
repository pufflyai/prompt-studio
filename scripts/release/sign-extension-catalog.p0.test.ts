import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
