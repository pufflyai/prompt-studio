import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { extensionSourceGit } from "pstdio-scripts/testing";
import {
  createSharedNamedSourceCheckout,
  prepareGitExtensionSource,
  prepareNamedSource,
} from "./extension-source-checkout";

const git = (cwd: string, ...args: string[]) =>
  extensionSourceGit(cwd, ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);

const commitVersion = (repo: string, version: string) => {
  writeFileSync(join(repo, "extensions", "demo", "version.txt"), version);
  git(repo, "add", ".");
  git(repo, "commit", "-m", version);
  return git(repo, "rev-parse", "HEAD");
};

describe("prepareGitExtensionSource", () => {
  let root: string;
  let repo: string;
  let firstCommit: string;
  let secondCommit: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "pstdio-extension-checkout-test-"));
    repo = join(root, "repo");
    mkdirSync(join(repo, "extensions", "demo"), { recursive: true });
    writeFileSync(join(repo, "outside.txt"), "not part of the extension");
    git(repo, "init", "-b", "main");
    // GitHub serves partial clones; a local repository needs this to honor `--filter=blob:none`.
    // Fetching by SHA needs no extra setting because Git protocol v2 lets clients request any commit.
    git(repo, "config", "uploadpack.allowFilter", "true");
    firstCommit = commitVersion(repo, "first");
    git(repo, "tag", "v1");
    secondCommit = commitVersion(repo, "second");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const checkout = async (ref: string, name: string) => {
    const origin = { kind: "git" as const, url: pathToFileURL(repo).href, path: "extensions/demo", ref };
    const target = join(root, name);
    mkdirSync(target);
    const source = await prepareGitExtensionSource(origin, target, ref);
    return { ...source, version: readFileSync(join(source.path, "version.txt"), "utf8") };
  };

  test("a release tag that moved after build cannot provide extension source", async () => {
    git(repo, "tag", "-f", "v1", secondCommit);
    const origin = { kind: "git" as const, url: pathToFileURL(repo).href, path: "extensions/demo", ref: "v1" };
    await expect(prepareGitExtensionSource(origin, join(root, "stage"), "v1", undefined, firstCommit)).rejects.toThrow(
      "commit",
    );
  });

  test("checks out the release in its own repository when launched from a Git hook", async () => {
    const foreign = join(root, "hook-repo");
    mkdirSync(foreign);
    git(foreign, "init");
    const previous = process.env.GIT_DIR;
    process.env.GIT_DIR = join(foreign, ".git");
    try {
      expect((await checkout(firstCommit, "hook-checkout")).version).toBe("first");
      expect(git(foreign, "remote")).toBe("");
    } finally {
      if (previous === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = previous;
    }
  });

  test("full-ID bootstrap retains an explicitly configured catalog commit", async () => {
    const previous = process.env.PSTDIO_EXTENSION_CATALOG;
    const catalog = join(root, "catalog.json");
    writeFileSync(
      catalog,
      JSON.stringify({
        version: 1,
        extensions: [
          {
            installName: "alice.demo",
            extensionId: "alice.demo",
            displayName: "Demo",
            description: "",
            default: true,
            origin: { kind: "git", url: pathToFileURL(repo).href, path: "extensions/demo", ref: firstCommit },
          },
        ],
      }),
    );
    process.env.PSTDIO_EXTENSION_CATALOG = catalog;
    try {
      const source = await prepareNamedSource(
        "alice.demo",
        join(root, "configured"),
        undefined,
        undefined,
        "psx:https://unused.registry.example",
        true,
      );
      expect(readFileSync(join(source.path, "version.txt"), "utf8")).toBe("first");
      expect(source.ref).toContain(firstCommit);
    } finally {
      if (previous === undefined) delete process.env.PSTDIO_EXTENSION_CATALOG;
      else process.env.PSTDIO_EXTENSION_CATALOG = previous;
    }
  });

  test("checks out a commit by its full SHA", async () => {
    const source = await checkout(firstCommit, "by-sha");

    expect(source.version).toBe("first");
    expect(source.ref).toContain(`@${firstCommit}#`);
  });

  test("checks out branch and tag names", async () => {
    const branch = await checkout("main", "by-branch");
    const tag = await checkout("v1", "by-tag");

    expect(branch.version).toBe("second");
    expect(branch.ref).toContain(`@${secondCommit}#`);
    expect(tag.version).toBe("first");
    expect(tag.ref).toContain(`@${firstCommit}#`);
  });
});

describe("createSharedNamedSourceCheckout", () => {
  test("passes cancellation to every Git operation", async () => {
    const controller = new AbortController();
    const calls: Array<{ signal?: AbortSignal }> = [];
    const runCommand = mock(async (_command: string, _args: string[], options: { signal?: AbortSignal }) => {
      calls.push(options);
      return { exitCode: 0, stderr: "", stdout: "commit" };
    });
    const checkout = await createSharedNamedSourceCheckout(["pstdio-planner"], {
      hostReleaseRef: "main",
      runCommand,
      signal: controller.signal,
    });

    try {
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.every((call) => call.signal === controller.signal)).toBe(true);
    } finally {
      checkout.cleanup();
    }
  });

  test("ends git options before the repository URL and ref and allows only https and file transport", async () => {
    const calls: string[][] = [];
    const runCommand = mock(async (_command: string, args: string[]) => {
      calls.push(args);
      return { exitCode: 0, stderr: "", stdout: "commit" };
    });
    const checkout = await createSharedNamedSourceCheckout(["pstdio-planner"], { hostReleaseRef: "main", runCommand });

    try {
      const transportConfig = [
        "-c",
        "protocol.allow=never",
        "-c",
        "protocol.https.allow=always",
        "-c",
        "protocol.file.allow=always",
      ];
      const url = "https://github.com/pufflyai/prompt-studio";
      const addRemote = calls.find((args) => args.includes(url)) ?? [];
      expect(addRemote.indexOf("--")).toBeGreaterThan(-1);
      expect(addRemote.indexOf("--")).toBeLessThan(addRemote.indexOf(url));
      const fetch = calls.find((args) => args.includes("fetch")) ?? [];
      expect(fetch.indexOf("--")).toBeGreaterThan(-1);
      expect(fetch.indexOf("--")).toBeLessThan(fetch.indexOf("main"));
      for (const subcommand of ["fetch", "checkout"]) {
        const call = calls.find((args) => args.includes(subcommand)) ?? [];
        expect(call.slice(0, transportConfig.length)).toEqual(transportConfig);
      }
    } finally {
      checkout.cleanup();
    }
  });
});
