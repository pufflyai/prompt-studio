import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPublishedExtensionAlternative } from "./published-extension-alternative";

test("offers a matching PSX release for a pinned Git source or a local checkout", async () => {
  const id = "pstdio.harness-codex";
  const url = "https://example.test";
  const alternative = createPublishedExtensionAlternative(async () => ({
    version: 1,
    extensions: [
      {
        extensionId: id,
        installName: id,
        displayName: "Codex",
        description: "",
        origin: { kind: "registry", url, path: id, ref: `psx:${url}` },
      },
    ],
  }));
  expect(await alternative.input(id)).toEqual({ source: id, registrySource: { id, url } });
  expect(await alternative.available({ source_kind: "git", extension_id: id, source_path: "/pinned" })).toBe(true);
  const root = mkdtempSync(join(tmpdir(), "published-alternative-"));
  try {
    const plain = join(root, "plain");
    const checkout = join(root, "checkout");
    mkdirSync(plain);
    mkdirSync(join(checkout, ".git"), { recursive: true });
    const source = { source_kind: "local_path", extension_id: "pstdio.harness-codex" };
    expect(await alternative.available({ ...source, source_path: plain })).toBe(false);
    expect(await alternative.available({ ...source, source_path: checkout })).toBe(true);
    expect(await alternative.available({ ...source, extension_id: "acme.local-only", source_path: checkout })).toBe(
      false,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
