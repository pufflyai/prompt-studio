import { expect } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { extensionSourceGit, extensionSourceGitEnvironment, extensionSourceRevision } from "pstdio-scripts/testing";

export const expectPackagedReleaseSourcePin = () => {
  const root = mkdtempSync(join(tmpdir(), "packaged-catalog-pin-"));
  const git = (...args: string[]) =>
    extensionSourceGit(root, ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
  try {
    git("init", "--quiet");
    mkdirSync(join(root, "extensions", "canvas"), { recursive: true });
    writeFileSync(join(root, "extensions", "canvas", "source.txt"), "release bytes");
    git("add", "extensions");
    git("commit", "-m", "release");
    git("tag", "stable");
    const sha = git("rev-parse", "HEAD");
    const stable = extensionSourceRevision(root, "stable");
    git("commit", "--allow-empty", "-m", "nightly version changes");
    const nightly = extensionSourceRevision(root, sha);
    const url = "https://catalog.example.test/extensions";
    const trust = join(root, "trust.json");
    const dir = join(root, "cache", "signed-extension-catalog");
    mkdirSync(dir, { recursive: true });
    const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const payload = Buffer.from(
      JSON.stringify({
        version: 2,
        catalogId: "fixture",
        sequence: 1,
        issuedAt: "2020-01-01T00:00:00Z",
        expiresAt: "2099-01-01T00:00:00Z",
        extensions: [],
      }),
    );
    const envelope = {
      version: 1,
      keyId: "operator",
      payload: payload.toString("base64"),
      signature: sign(
        null,
        Buffer.concat([Buffer.from("pstdio-extension-catalog-v1\n"), payload]),
        privateKey,
      ).toString("base64"),
    };
    const writeCache = (signature: string) =>
      writeFileSync(
        join(dir, digest(JSON.stringify([url, "fixture"])) + ".json"),
        JSON.stringify({ sequence: 1, digest: digest(payload), envelope: JSON.stringify({ ...envelope, signature }) }),
      );
    writeFileSync(
      trust,
      JSON.stringify({
        version: 1,
        catalogs: [
          {
            url,
            catalogId: "fixture",
            keys: [{ id: "operator", publicKeyPem: publicKey.export({ type: "spki", format: "pem" }) }],
          },
        ],
      }),
    );
    for (const [style, revision] of [
      ["stable", stable],
      ["nightly", nightly],
    ] as const) {
      const binary = join(root, style + "-cli" + (process.platform === "win32" ? ".exe" : ""));
      execFileSync(process.execPath, [
        "build",
        "--conditions",
        "source",
        "--compile",
        "--define",
        `PSTDIO_BUILD_EXTENSION_SOURCE_COMMIT=${JSON.stringify(revision.commit)}`,
        join(
          dirname(Bun.resolveSync("pstdio-api/app", import.meta.dir)),
          "features/extensions/release-source-pin.fixture.ts",
        ),
        "--outfile",
        binary,
      ]);
      const run = (arg: string) =>
        spawnSync(binary, [arg, mkdtempSync(join(root, "checkout-"))], {
          cwd: root,
          encoding: "utf8",
          env: {
            ...extensionSourceGitEnvironment(),
            GIT_CONFIG_COUNT: "1",
            GIT_CONFIG_KEY_0: "url." + pathToFileURL(root).href + ".insteadOf",
            GIT_CONFIG_VALUE_0: "https://github.com/pufflyai/prompt-studio",
            PSTDIO_HOME: root,
            PSTDIO_EXTENSION_CATALOG: "",
            PSTDIO_BUILD_EXTENSION_SOURCE_COMMIT: git("rev-parse", "HEAD"),
            PSTDIO_SIGNED_EXTENSION_CATALOG: url,
            PSTDIO_EXTENSION_CATALOG_TRUST_FILE: trust,
          },
        });
      git("tag", "-f", "stable", sha);
      expect(run(style === "stable" ? "stable" : sha).stdout.trim()).toBe("release bytes");
      git("tag", "-f", "stable", "HEAD");
      expect(run("stable").stderr).toContain("trusted release commit");
      writeCache(envelope.signature);
      expect(run("catalog").status).toBe(0);
      writeCache(Buffer.alloc(64).toString("base64"));
      expect(run("catalog").status).not.toBe(0);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
