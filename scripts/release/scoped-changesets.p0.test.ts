import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scopedChangesetStatus, versionScopedChangesets } from "./scoped-changesets";

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-scoped-release-"));
  await mkdir(join(root, ".changeset"));
  await Bun.write(
    join(root, "package.json"),
    JSON.stringify({ name: "fixture", private: true, workspaces: ["packages/*"] }),
  );
  await Bun.write(
    join(root, ".changeset/config.json"),
    JSON.stringify({
      commit: false,
      fixed: [["host", "sdk"]],
      snapshot: { useCalculatedVersion: true, prereleaseTemplate: "{tag}.{datetime}" },
      privatePackages: { version: true },
    }),
  );
  for (const name of ["host", "sdk", "starter", "unrelated"]) {
    await Bun.write(join(root, "packages", name, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  }
  await Bun.write(join(root, ".changeset/mixed.md"), '---\n"host": minor\n"starter": patch\n---\n\nShared note.\n');
  await Bun.write(join(root, ".changeset/other.md"), '---\n"unrelated": patch\n---\n\nOther note.\n');
  const git = Bun.spawnSync(["git", "init", "-b", "main"], { cwd: root });
  if (git.exitCode) throw new Error(git.stderr.toString());
  return root;
};

const version = async (root: string, name: string) =>
  (await Bun.file(join(root, "packages", name, "package.json")).json()).version;

for (const first of ["extension", "core"] as const) {
  test(`releasing the ${first} first preserves the other part of a shared release note`, async () => {
    const root = await fixture();
    try {
      const ext = new Set(["starter"]);
      const core = new Set(["host", "sdk"]);
      await versionScopedChangesets(root, first === "extension" ? ext : core);
      expect(await version(root, "starter")).toBe(first === "extension" ? "1.0.1" : "1.0.0");
      expect(await version(root, "host")).toBe(first === "core" ? "1.1.0" : "1.0.0");
      const remainder = first === "extension" ? '"host": minor' : '"starter": patch';
      expect(await Bun.file(join(root, ".changeset/mixed.md")).text()).toBe(`---\n${remainder}\n---\n\nShared note.\n`);
      await versionScopedChangesets(root, first === "extension" ? core : ext);
      expect(await version(root, "starter")).toBe("1.0.1");
      expect(await version(root, "host")).toBe("1.1.0");
      expect(await version(root, "sdk")).toBe("1.1.0");
      expect(await version(root, "unrelated")).toBe("1.0.0");
      for (const name of ["host", "starter"]) {
        const changelog = await Bun.file(join(root, "packages", name, "CHANGELOG.md")).text();
        expect(changelog.match(/Shared note\./g)).toHaveLength(1);
      }
      expect(await Bun.file(join(root, ".changeset/mixed.md")).exists()).toBe(false);
      expect(await Bun.file(join(root, ".changeset/other.md")).exists()).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test("splitting a shared Changeset preserves the BOM and original body line endings", async () => {
  const root = await fixture();
  try {
    const mixed = join(root, ".changeset/mixed.md");
    const body = "Shared note.\r\nSecond line.\n";
    await Bun.write(mixed, `\uFEFF---\n"host": minor\r\n"starter": patch\n---\n\n${body}`);
    await versionScopedChangesets(root, new Set(["starter"]));
    expect(await readFile(mixed, "utf8")).toBe(`\uFEFF---\n"host": minor\n---\n\n${body}`);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("release status restores unrelated notes without writing unchanged read-only notes", async () => {
  const root = await fixture();
  const readonly = join(root, ".changeset/a-core.md");
  try {
    const body = '---\n"host": patch\n---\n\nRead-only note.\n';
    await Bun.write(readonly, body);
    await chmod(readonly, 0o444);
    const unrelated = join(root, ".changeset/other.md");
    const original = `\uFEFF${await readFile(unrelated, "utf8")}`;
    await Bun.write(unrelated, original);
    await scopedChangesetStatus(root, new Set(["host", "sdk"]), "status.json");
    expect(await Bun.file(readonly).text()).toBe(body);
    expect(await readFile(unrelated, "utf8")).toBe(original);
  } finally {
    await chmod(readonly, 0o644);
    await rm(root, { recursive: true, force: true });
  }
});

test("a core snapshot leaves extension versions and all pending changesets intact", async () => {
  const root = await fixture();
  try {
    const mixed = Bun.file(join(root, ".changeset/mixed.md"));
    const original = await mixed.text();
    await versionScopedChangesets(root, new Set(["host", "sdk"]), {
      snapshotArgs: ["--snapshot", "nightly"],
      synthetic: { name: "nightly-build.md", content: '---\n"host": patch\n---\n\nNightly build.\n' },
    });
    expect(await version(root, "host")).toMatch(/^1\.1\.0-nightly\./);
    expect(await version(root, "sdk")).toBe(await version(root, "host"));
    expect(await version(root, "starter")).toBe("1.0.0");
    expect(await version(root, "unrelated")).toBe("1.0.0");
    expect(await mixed.text()).toBe(original);
    expect(await Bun.file(join(root, ".changeset/other.md")).exists()).toBe(true);
    expect(await Bun.file(join(root, ".changeset/nightly-build.md")).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a missing selected version leaves every change unconsumed", async () => {
  const root = await fixture();
  try {
    const mixed = Bun.file(join(root, ".changeset/mixed.md"));
    const original = await mixed.text();
    await expect(
      versionScopedChangesets(root, new Set(["starter", "missing"]), { requireEveryPackage: true }),
    ).rejects.toThrow("No pending release for: missing.");
    expect(await version(root, "starter")).toBe("1.0.0");
    expect(await mixed.text()).toBe(original);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a failed lockfile update restores the workspace so versioning can be retried", async () => {
  const root = await fixture();
  try {
    const mixed = Bun.file(join(root, ".changeset/mixed.md"));
    const changelog = Bun.file(join(root, "packages/starter/CHANGELOG.md"));
    const lockfile = join(root, "bun.lock");
    const original = await mixed.text();
    await Bun.write(lockfile, "original lock");
    const selected = new Set(["starter"]);
    await expect(
      versionScopedChangesets(root, selected, {
        requireEveryPackage: true,
        finish: async () => {
          expect(await version(root, "starter")).toBe("1.0.1");
          await Bun.write(lockfile, "incomplete lock");
          throw new Error("Lockfile update failed");
        },
      }),
    ).rejects.toThrow("Lockfile update failed");
    expect(await version(root, "starter")).toBe("1.0.0");
    expect(await changelog.exists()).toBe(false);
    expect(await mixed.text()).toBe(original);
    expect(await Bun.file(lockfile).text()).toBe("original lock");
    await versionScopedChangesets(root, selected, { requireEveryPackage: true });
    expect(await version(root, "starter")).toBe("1.0.1");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("overlapping release commands cannot change each other's Changeset selection", async () => {
  const root = await fixture();
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const ext = versionScopedChangesets(root, new Set(["starter"]), {
    finish: async () => {
      started.resolve();
      await finish.promise;
    },
  });
  try {
    await Promise.race([started.promise, ext]);
    await expect(versionScopedChangesets(root, new Set(["host", "sdk"]))).rejects.toThrow(
      "Another version command is using this checkout",
    );
    expect(await version(root, "host")).toBe("1.0.0");
    finish.resolve();
    await ext;
    await versionScopedChangesets(root, new Set(["host", "sdk"]));
    expect(await version(root, "host")).toBe("1.1.0");
    expect(await version(root, "starter")).toBe("1.0.1");
  } finally {
    finish.resolve();
    await ext.catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test.each([
  "failed child command",
  "SIGINT",
] as const)("core release keeps its lock and restores files after %s", async (failure) => {
  const root = await fixture();
  const manifest = join(root, "packages/host/package.json");
  await Bun.write(manifest, JSON.stringify({ name: "pstdio", version: "1.0.0" }));
  const mixed = join(root, ".changeset/mixed.md");
  const original = (await Bun.file(mixed).text()).replace('"host"', '"pstdio"');
  await Bun.write(mixed, original);
  await Bun.write(join(root, ".changeset/config.json"), JSON.stringify({ commit: false, fixed: [["pstdio", "sdk"]] }));
  await Bun.write(
    join(root, "scripts/package.json"),
    JSON.stringify({ scripts: { "release:platforms:sync": "bun stage.ts" } }),
  );
  await Bun.write(
    join(root, "scripts/stage.ts"),
    'await Bun.write("entered", ""); while (!(await Bun.file("cancel").exists())) await Bun.sleep(10); process.exit(1);',
  );
  const { PSTDIO_STABLE_TAG: _unused, ...env } = process.env;
  const core = Bun.spawn([process.execPath, join(import.meta.dir, "version-core.ts")], {
    cwd: root,
    env,
    stdout: "ignore",
    stderr: "pipe",
  });
  const stderr = new Response(core.stderr).text();
  try {
    const entered = Bun.file(join(root, "scripts/entered"));
    const deadline = Date.now() + 5_000;
    while (!(await entered.exists())) {
      if (core.exitCode !== null) throw new Error(await stderr);
      if (Date.now() > deadline) throw new Error("The core release did not reach platform sync.");
      await Bun.sleep(10);
    }
    expect(await version(root, "host")).toBe("1.1.0");
    await expect(versionScopedChangesets(root, new Set(["starter"]))).rejects.toThrow(
      "Another version command is using this checkout",
    );
    if (failure === "SIGINT") core.kill("SIGINT");
    else await Bun.write(join(root, "scripts/cancel"), "");
    expect(await core.exited).not.toBe(0);
    expect(await stderr).toContain(
      failure === "SIGINT" ? "Release versioning was interrupted." : "release:platforms:sync failed",
    );
    expect(await version(root, "host")).toBe("1.0.0");
    expect(await version(root, "starter")).toBe("1.0.0");
    expect(await Bun.file(mixed).text()).toBe(original);
    expect(await Bun.file(join(root, ".changeset/.scoped-release.lock")).exists()).toBe(false);
  } finally {
    await Bun.write(join(root, "scripts/cancel"), "");
    await core.exited;
    await rm(root, { recursive: true, force: true });
  }
}, 10_000);
