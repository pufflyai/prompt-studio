import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expectRejection } from "../test-utils/expect-rejection";
import { createWorkspaceFilesMount } from "./artifact-mount";
import { createSafeFileRoot } from "./safe-file-root";
import { createWorkspaceFileAccess } from "./workspace-file-access";
import type { KeptWorkspaceFile } from "./workspace-sync-dir";

const tempDirs: string[] = [];

const createTempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "pstdio-wsfiles-"));
  tempDirs.push(dir);
  return dir;
};

const createSyncMount = (root: string, kept: KeptWorkspaceFile[] = []) =>
  createWorkspaceFilesMount(root, {
    syncStateRoot: join(root, ".workspace-sync-state"),
    onKeptFile: (file) => kept.push(file),
  });

const writeWorkspaceFile = (root: string, path: string, content: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};

const readWorkspaceFile = (root: string, path: string) => readFileSync(join(root, path), "utf8");

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("workspace entry operations protect real Git metadata and symlink aliases", async () => {
  const root = createTempDir();
  mkdirSync(join(root, ".git/hooks"), { recursive: true });
  writeFileSync(join(root, ".git/config"), "protected");
  writeFileSync(join(root, "notes.txt"), "keep");
  symlinkSync(join(root, ".git"), join(root, "metadata-alias"), "dir");
  const mount = createWorkspaceFilesMount(root);
  for (const directory of [".git", "metadata-alias"]) {
    await expectRejection(mount.readFile(`${directory}/config`, 1024)).toThrow("Git metadata");
    await expectRejection(mount.writeTextFile(`${directory}/config`, "changed", 1024)).toThrow("Git metadata");
    await expectRejection(mount.createTextFile(`${directory}/hooks/new-hook`, "changed", 1024)).toThrow("Git metadata");
    await expectRejection(mount.createDirectory(`${directory}/new-dir`)).toThrow("Git metadata");
    await expectRejection(mount.listEntries(directory)).toThrow("Git metadata");
    await expectRejection(mount.searchEntries("config", 10, directory)).toThrow("Git metadata");
    await expectRejection(mount.moveEntry("notes.txt", `${directory}/notes.txt`)).toThrow("Git metadata");
    await expectRejection(mount.deleteEntry(`${directory}/config`)).toThrow("Git metadata");
  }
  expect((await mount.listEntries()).map((entry) => entry.path)).toEqual(["notes.txt"]);
  expect((await mount.searchEntries("config", 10)).entries).toEqual([]);
  expect(readFileSync(join(root, ".git/config"), "utf8")).toBe("protected");
});

test("workspace saves do not recreate a file deleted after path resolution", async () => {
  const root = createTempDir();
  const path = join(root, "notes.txt");
  writeFileSync(path, "keep");
  const filesRoot = createSafeFileRoot(root);
  let resolves = 0;
  const mount = createWorkspaceFileAccess({
    ...filesRoot,
    resolveExisting: async (entry) => {
      const resolved = await filesRoot.resolveExisting(entry);
      if (entry === "notes.txt" && ++resolves === 2) rmSync(path);
      return resolved;
    },
  });
  await expectRejection(mount.writeTextFile("notes.txt", "saved", 1024)).toThrow();
  expect(existsSync(path)).toBe(false);
});

describe("createWorkspaceFilesMount.syncDir", () => {
  test("writes the given set, then updates and prunes to match a smaller set", async () => {
    const root = createTempDir();
    let mount = createSyncMount(root);

    await mount.syncDir(".claude/skills", [
      { path: "a/SKILL.md", content: "A" },
      { path: "b/SKILL.md", content: "B" },
    ]);
    expect(readFileSync(join(root, ".claude/skills/a/SKILL.md"), "utf8")).toBe("A");
    expect(readFileSync(join(root, ".claude/skills/b/SKILL.md"), "utf8")).toBe("B");

    mount = createSyncMount(root);
    await mount.syncDir(".claude/skills", [{ path: "a/SKILL.md", content: "A2" }]);
    expect(readFileSync(join(root, ".claude/skills/a/SKILL.md"), "utf8")).toBe("A2");
    expect(existsSync(join(root, ".claude/skills/b/SKILL.md"))).toBe(false);
  });

  test("keeps a same-path file it did not write and never prunes it", async () => {
    const root = createTempDir();
    writeWorkspaceFile(root, ".claude/skills/review/SKILL.md", "Local");
    const kept: KeptWorkspaceFile[] = [];

    await createSyncMount(root, kept).syncDir(".claude/skills", [{ path: "review/SKILL.md", content: "Extension" }]);
    await createSyncMount(root, kept).syncDir(".claude/skills", []);

    expect(readWorkspaceFile(root, ".claude/skills/review/SKILL.md")).toBe("Local");
    expect(kept).toEqual([{ path: ".claude/skills/review/SKILL.md", reason: "unmanaged" }]);
  });

  test("adopts an existing file with the wanted content, then updates it", async () => {
    const root = createTempDir();
    writeWorkspaceFile(root, ".claude/skills/review/SKILL.md", "Extension");
    const kept: KeptWorkspaceFile[] = [];

    await createSyncMount(root, kept).syncDir(".claude/skills", [{ path: "review/SKILL.md", content: "Extension" }]);
    await createSyncMount(root, kept).syncDir(".claude/skills", [{ path: "review/SKILL.md", content: "Extension 2" }]);

    expect(readWorkspaceFile(root, ".claude/skills/review/SKILL.md")).toBe("Extension 2");
    expect(kept).toEqual([]);
  });

  test("keeps a file the user edited after a sync and stops managing it", async () => {
    const root = createTempDir();
    const kept: KeptWorkspaceFile[] = [];
    await createSyncMount(root, kept).syncDir(".claude/skills", [{ path: "review/SKILL.md", content: "Extension" }]);
    writeWorkspaceFile(root, ".claude/skills/review/SKILL.md", "Mine");

    await createSyncMount(root, kept).syncDir(".claude/skills", [{ path: "review/SKILL.md", content: "Extension 2" }]);
    await createSyncMount(root, kept).syncDir(".claude/skills", []);

    expect(readWorkspaceFile(root, ".claude/skills/review/SKILL.md")).toBe("Mine");
    expect(kept).toEqual([{ path: ".claude/skills/review/SKILL.md", reason: "edited" }]);
  });

  test("prunes unedited managed files and keeps edited ones that leave the set", async () => {
    const root = createTempDir();
    const kept: KeptWorkspaceFile[] = [];
    await createSyncMount(root, kept).syncDir(".claude/skills", [
      { path: "a/SKILL.md", content: "A" },
      { path: "b/SKILL.md", content: "B" },
    ]);
    writeWorkspaceFile(root, ".claude/skills/b/SKILL.md", "B edited");

    await createSyncMount(root, kept).syncDir(".claude/skills", []);
    await createSyncMount(root, kept).syncDir(".claude/skills", []);

    expect(existsSync(join(root, ".claude/skills/a/SKILL.md"))).toBe(false);
    expect(readWorkspaceFile(root, ".claude/skills/b/SKILL.md")).toBe("B edited");
    expect(kept).toEqual([{ path: ".claude/skills/b/SKILL.md", reason: "edited" }]);
  });

  test("keeps updating files recorded by sync state without content hashes", async () => {
    const root = createTempDir();
    writeWorkspaceFile(root, ".claude/skills/review/SKILL.md", "Old extension");
    const stateFile = `${createHash("sha256").update(".claude/skills").digest("hex")}.json`;
    writeWorkspaceFile(
      root,
      join(".workspace-sync-state", stateFile),
      JSON.stringify({ version: 1, dir: ".claude/skills", files: [".claude/skills/review/SKILL.md"] }),
    );
    const kept: KeptWorkspaceFile[] = [];

    await createSyncMount(root, kept).syncDir(".claude/skills", [{ path: "review/SKILL.md", content: "New" }]);
    writeWorkspaceFile(root, ".claude/skills/review/SKILL.md", "Mine");
    await createSyncMount(root, kept).syncDir(".claude/skills", [{ path: "review/SKILL.md", content: "Newer" }]);

    expect(readWorkspaceFile(root, ".claude/skills/review/SKILL.md")).toBe("Mine");
    expect(kept).toEqual([{ path: ".claude/skills/review/SKILL.md", reason: "edited" }]);
  });

  test("two syncs of the same dir at once both create the new folders", async () => {
    const root = createTempDir();
    const files = Array.from({ length: 20 }, (_, index) => ({ path: `skill-${index}/SKILL.md`, content: `${index}` }));

    await Promise.all([
      createSyncMount(root).syncDir(".claude/skills", files),
      createSyncMount(root).syncDir(".claude/skills", files),
    ]);

    expect(readFileSync(join(root, ".claude/skills/skill-19/SKILL.md"), "utf8")).toBe("19");
  });

  test("preserves repository files that were not installed by Prompt Studio", async () => {
    const root = createTempDir();
    mkdirSync(join(root, ".claude/skills/local-skill"), { recursive: true });
    writeFileSync(join(root, ".claude/skills/local-skill/SKILL.md"), "Local");
    let mount = createSyncMount(root);

    await mount.syncDir(".claude/skills", [{ path: "extension-skill/SKILL.md", content: "Extension" }]);
    mount = createSyncMount(root);
    await mount.syncDir(".claude/skills", []);

    expect(readFileSync(join(root, ".claude/skills/local-skill/SKILL.md"), "utf8")).toBe("Local");
    expect(existsSync(join(root, ".claude/skills/extension-skill/SKILL.md"))).toBe(false);
  });

  test("leaves files outside the synced dir untouched", async () => {
    const root = createTempDir();
    const mount = createSyncMount(root);

    await mount.writeText(".pstdio/config.json", "{}");
    await mount.syncDir(".claude/skills", [{ path: "a/SKILL.md", content: "A" }]);

    expect(existsSync(join(root, ".pstdio/config.json"))).toBe(true);
  });

  test("rejects file paths that escape the synced dir", async () => {
    const root = createTempDir();
    const mount = createSyncMount(root);

    await expectRejection(mount.syncDir(".claude/skills", [{ path: "../outside.txt", content: "x" }])).toThrow(
      /escapes/,
    );
    await expectRejection(mount.syncDir(".claude/skills", [{ path: "skill/../../outside.txt", content: "x" }])).toThrow(
      /escapes/,
    );
    expect(existsSync(join(root, ".claude/outside.txt"))).toBe(false);
    expect(existsSync(join(root, "outside.txt"))).toBe(false);
  });
});

describe("createWorkspaceFilesMount browsing", () => {
  test("a selective search does not resolve every unrelated file in a large folder", async () => {
    const root = createTempDir();
    writeWorkspaceFile(root, "src/demo.ts", "demo");
    const files = createSafeFileRoot(root);
    let resolutions = 0;
    const mount = createWorkspaceFileAccess({
      ...files,
      resolveExisting: async (path) => {
        resolutions++;
        return files.resolveExisting(path);
      },
    });

    await mount.searchEntries("Demo", 500);
    const baseline = resolutions;
    for (let i = 0; i < 100; i++) writeWorkspaceFile(root, `src/file-${i}.ts`, "");
    resolutions = 0;
    const result = await mount.searchEntries("Demo", 500);
    expect(result.entries).toMatchObject([{ path: "src/demo.ts", size: 4, modifiedAt: expect.any(String) }]);
    expect(resolutions).toBe(baseline);
  });

  test("search follows safe links once without crossing workspace or Git boundaries", async () => {
    const root = createTempDir();
    const outside = createTempDir();
    writeWorkspaceFile(root, "src/nested/demo.ts", "");
    writeWorkspaceFile(root, "src/.git/demo.ts", "");
    writeWorkspaceFile(outside, "demo.ts", "");
    symlinkSync(root, join(root, "src/loop"), "junction");
    symlinkSync(outside, join(root, "src/other"), "junction");
    symlinkSync(join(root, "src/nested"), join(root, "src/demo-link"), "junction");

    const result = await createWorkspaceFilesMount(root).searchEntries("demo", 10);
    expect(result.entries.map((entry) => entry.path)).toEqual(["src/demo-link", "src/nested/demo.ts"]);
  });

  test("matching protected migration backups do not interrupt search or hide live files", async () => {
    const root = createTempDir();
    const owner = ".pstdio/extension-storage/pstdio.notes";
    const backup = `${owner}/.extension-identity-original`;
    writeWorkspaceFile(root, `${backup}/draft.md`, "original");
    writeWorkspaceFile(root, `${owner}/draft.md`, "live");
    symlinkSync(join(root, backup), join(root, "alias"), "junction");

    const result = await createWorkspaceFilesMount(root).searchEntries("pstdio.notes", 10);
    expect(result.entries.map((entry) => entry.path)).toEqual([owner, `${owner}/draft.md`]);
  });

  test("cancels a workspace search when the user replaces the query", async () => {
    const root = createTempDir();
    writeWorkspaceFile(root, "src/demo.ts", "");
    const controller = new AbortController();
    const mount = createWorkspaceFilesMount(root, { signal: controller.signal });
    const search = mount.searchEntries("demo", 500);
    controller.abort(new Error("Search replaced"));
    await expectRejection(search).toThrow("Search replaced");
  });

  test("searches project files without descending into installed dependencies", async () => {
    const root = createTempDir();
    writeWorkspaceFile(root, "docs/report.md", "report");
    writeWorkspaceFile(root, ".pstdio/config.json", "{}");
    writeWorkspaceFile(root, "node_modules/example/report.js", "dependency");
    writeWorkspaceFile(root, ".pstdio/extensions/tool/node_modules/example/report.js", "dependency");
    const mount = createWorkspaceFilesMount(root);

    expect((await mount.searchEntries("report", 10)).entries.map((entry) => entry.path)).toEqual(["docs/report.md"]);
    expect((await mount.searchEntries("config", 10)).entries.map((entry) => entry.path)).toEqual([
      ".pstdio/config.json",
    ]);
    expect((await mount.listEntries("node_modules/example")).map((entry) => entry.name)).toEqual(["report.js"]);
    expect((await mount.searchEntries("report", 10, "node_modules/example")).entries).toHaveLength(1);
  });

  test("lists immediate files and directories without exposing .git", async () => {
    const root = createTempDir();
    mkdirSync(join(root, ".git/objects"), { recursive: true });
    mkdirSync(join(root, "src/nested"), { recursive: true });
    writeFileSync(join(root, ".git/config"), "private");
    writeFileSync(join(root, "README.md"), "readme");
    writeFileSync(join(root, "src/index.ts"), "export {};");
    const mount = createWorkspaceFilesMount(root);

    expect((await mount.listEntries()).map(({ name, path, type }) => ({ name, path, type }))).toEqual([
      { name: "src", path: "src", type: "directory" },
      { name: "README.md", path: "README.md", type: "file" },
    ]);
    expect((await mount.listEntries("src")).map(({ path, type }) => ({ path, type }))).toEqual([
      { path: "src/nested", type: "directory" },
      { path: "src/index.ts", type: "file" },
    ]);
  });

  test("searches files and directories in stable order and stops after limit plus one", async () => {
    const root = createTempDir();
    mkdirSync(join(root, ".git"), { recursive: true });
    mkdirSync(join(root, "docs"), { recursive: true });
    mkdirSync(join(root, "match-dir"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, ".git/match-secret"), "private");
    writeFileSync(join(root, "docs/match-notes.md"), "notes");
    writeFileSync(join(root, "match-dir/file.txt"), "text");
    writeFileSync(join(root, "src/match.ts"), "export {};");
    const mount = createWorkspaceFilesMount(root);

    const result = await mount.searchEntries("match", 2);

    expect(result.entries.map((entry) => entry.path)).toEqual(["match-dir", "docs/match-notes.md"]);
    expect(result.truncated).toBe(true);
    expect(result.entries.every((entry) => !entry.path.startsWith(".git"))).toBe(true);
  });

  test("creates, reads, updates, and deletes workspace entries", async () => {
    const root = createTempDir();
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "notes.txt"), "before");
    const mount = createWorkspaceFilesMount(root);

    await mount.createTextFile("docs/new.md", "new", 16);
    expect(readFileSync(join(root, "docs/new.md"), "utf8")).toBe("new");

    const file = await mount.readFile("notes.txt", 16);
    expect(new TextDecoder().decode(file.bytes)).toBe("before");
    expect(file.size).toBe(6);
    expect(await mount.resolveEntryPath("docs")).toEqual({
      absolutePath: realpathSync.native(join(root, "docs")),
      type: "directory",
    });
    expect(await mount.resolveEntryPath("notes.txt")).toEqual({
      absolutePath: realpathSync.native(join(root, "notes.txt")),
      type: "file",
    });

    await mount.writeTextFile("notes.txt", "after", 16);
    expect(readFileSync(join(root, "notes.txt"), "utf8")).toBe("after");
    await mount.deleteEntry("notes.txt");
    expect(existsSync(join(root, "notes.txt"))).toBe(false);

    mkdirSync(join(root, "delete-me/nested"), { recursive: true });
    writeFileSync(join(root, "delete-me/nested/file.txt"), "nested");
    await mount.deleteEntry("delete-me");
    expect(existsSync(join(root, "delete-me"))).toBe(false);

    mkdirSync(join(root, ".git"));
    writeFileSync(join(root, ".git/config"), "protected");
    await expectRejection(mount.deleteEntry(".git")).toThrow(/git metadata/i);
    expect(existsSync(join(root, ".git/config"))).toBe(true);

    await expectRejection(mount.createTextFile("docs/new.md", "duplicate", 16)).toThrow(/already exists/i);
    await expectRejection(mount.createTextFile("missing/new.md", "new", 16)).toThrow(/not found/i);
    await expectRejection(mount.writeTextFile("missing.txt", "new", 16)).toThrow(/not found/i);
    await expectRejection(mount.createTextFile("large.txt", "too long", 3)).toThrow(/too large/i);
    await expectRejection(mount.deleteEntry("")).toThrow(/workspace root/i);
  });

  test("creates one directory under an existing parent without replacing entries", async () => {
    const root = createTempDir();
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "existing.txt"), "keep");
    const mount = createWorkspaceFilesMount(root);

    await mount.createDirectory("docs/generated");

    expect(await mount.resolveEntryPath("docs/generated")).toMatchObject({ type: "directory" });
    await expectRejection(mount.createDirectory("existing.txt")).toThrow(/already exists/i);
    await expectRejection(mount.createDirectory("missing/generated")).toThrow(/not found/i);
  });

  test("moves and renames files and directories without replacing existing entries", async () => {
    const root = createTempDir();
    mkdirSync(join(root, "docs"));
    mkdirSync(join(root, "source/nested"), { recursive: true });
    writeFileSync(join(root, "notes.txt"), "notes");
    writeFileSync(join(root, "docs/existing.txt"), "keep");
    writeFileSync(join(root, "source/nested/file.txt"), "nested");
    const mount = createWorkspaceFilesMount(root);

    await mount.moveEntry("notes.txt", "docs/renamed.txt");
    await mount.moveEntry("source", "docs/source-renamed");

    expect(existsSync(join(root, "notes.txt"))).toBe(false);
    expect(readFileSync(join(root, "docs/renamed.txt"), "utf8")).toBe("notes");
    expect(existsSync(join(root, "source"))).toBe(false);
    expect(readFileSync(join(root, "docs/source-renamed/nested/file.txt"), "utf8")).toBe("nested");
    await expectRejection(mount.moveEntry("docs/renamed.txt", "docs/existing.txt")).toThrow(/already exists/i);
    await expectRejection(mount.moveEntry("docs", "docs/source-renamed/docs")).toThrow(/inside itself/i);
    expect(readFileSync(join(root, "docs/existing.txt"), "utf8")).toBe("keep");
  });
});
