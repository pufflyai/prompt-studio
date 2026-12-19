import { existsSync } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { GitError, git, gitBytes } from "pstdio-wt";

export class WorkspaceMergeError extends Error {}

const pendingMerges = new Map<string, Promise<unknown>>();

export const serializeRepositoryMerge = async <T>(repo: string, operation: () => Promise<T>): Promise<T> => {
  const pending = (pendingMerges.get(repo) ?? Promise.resolve()).catch(() => {}).then(operation);
  pendingMerges.set(repo, pending);
  try {
    return await pending;
  } finally {
    if (pendingMerges.get(repo) === pending) pendingMerges.delete(repo);
  }
};

type PreparedMerge = { operation: string; sourceSha: string; before: string; targetRef: string };
type CommittedMerge = PreparedMerge & { commitSha: string };

const workInProgress = async (repo: string) => {
  const names = [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-apply",
    "rebase-merge",
    "sequencer",
    "BISECT_LOG",
  ];
  const paths = await git(repo, ["rev-parse", ...names.flatMap((name) => ["--git-path", name])]);
  return paths.split("\n").some((path) => existsSync(resolve(repo, path)));
};

const configured = (repo: string, key: string, type?: string) =>
  git(repo, ["config", ...(type ? [`--type=${type}`] : []), "--get", key]).catch((error: unknown) => {
    if (error instanceof GitError && error.exitCode === 1) return undefined;
    throw error;
  });

const runHook = async (repo: string, name: string, args: string[] = [], env?: Record<string, string>) => {
  try {
    await git(repo, ["hook", "run", "--ignore-missing", name, ...(args.length ? ["--", ...args] : [])], { env });
  } catch (error) {
    if (!(error instanceof GitError) || !error.stderr.includes("'hook' is not a git command")) throw error;
    const path = resolve(repo, await git(repo, ["rev-parse", "--git-path", `hooks/${name}`]));
    // Older Git can run the same hook in its own shell. Paths remain arguments.
    await git(
      repo,
      ["-c", 'alias.pstdio-run-hook=!f() { if [ -x "$1" ]; then exec "$@"; fi; }; f', "pstdio-run-hook", path, ...args],
      { env },
    );
  }
};

// Latin-1 keeps a reversible one-character representation of each Git path byte.
const pathList = async (repo: string, args: string[]) =>
  (await gitBytes(repo, [...args, "-z"])).toString("latin1").split("\0").filter(Boolean);

const diskPathIdentity = async (repo: string, path: string) => {
  try {
    const fullPath = Buffer.concat([Buffer.from(`${repo}${sep}`), Buffer.from(path, "latin1")]);
    const { dev, ino } = await lstat(fullPath, { bigint: true });
    return `${dev}:${ino}`;
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return undefined;
    throw error;
  }
};

const ancestorPaths = (path: string) => {
  const segments = path.split("/");
  return segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join("/"));
};

const protectIgnoredPaths = async (repo: string, before: string, tree: string) => {
  const added = await pathList(repo, [
    "diff-tree",
    "-r",
    "--no-commit-id",
    "--name-only",
    "--no-renames",
    "--diff-filter=A",
    before,
    tree,
  ]);
  if (!added.length) return;
  const ignored = (await pathList(repo, ["ls-files", "--others", "--ignored", "--exclude-standard"])).map((path) =>
    path.replace(/\/$/, ""),
  );
  if (!ignored.length) return;
  const identities = (paths: string[]) =>
    Promise.all([...new Set(paths)].map((path) => diskPathIdentity(repo, path))).then(
      (found) => new Set(found.filter((identity) => identity !== undefined)),
    );
  // Compare actual files, so case variations and filesystem-specific Unicode aliases
  // are treated the same way as they are by checkout on this device.
  const [existing, ancestors, ignoredFiles, ignoredAncestors] = await Promise.all([
    identities(added),
    identities(added.flatMap(ancestorPaths)),
    identities(ignored),
    identities(ignored.flatMap(ancestorPaths)),
  ]);
  if (
    [...existing].some((id) => ignoredFiles.has(id) || ignoredAncestors.has(id)) ||
    [...ancestors].some((id) => ignoredFiles.has(id))
  )
    throw new WorkspaceMergeError("The merge would overwrite ignored files in the target checkout.");
};

const checkoutFileSettings = new Set(["core.attributesfile", "gpg.ssh.allowedsignersfile", "gpg.ssh.revocationfile"]);

const effectiveMergeSettings = async (repo: string) => {
  const pattern =
    "^(merge\\.|filter\\.|user\\.|gpg\\.|diff\\.renames|core\\.(autocrlf|eol|filemode|symlinks|ignorecase|attributesfile|precomposeunicode)$)";
  const config = await gitBytes(repo, ["config", "--null", "--get-regexp", pattern]).catch((error: unknown) => {
    if (error instanceof GitError && error.exitCode === 1) return Buffer.alloc(0);
    throw error;
  });
  const entries = config.toString().split("\0").filter(Boolean);
  return Promise.all(
    entries.map(async (entry) => {
      const split = entry.indexOf("\n");
      if (split < 0) return [entry, "true"] as const;
      const key = entry.slice(0, split);
      const value = entry.slice(split + 1);
      if (!value || !checkoutFileSettings.has(key.toLowerCase())) return [key, value] as const;
      return [key, resolve(repo, await git(repo, ["config", "--path", "--get", key]))] as const;
    }),
  );
};

const computeNativeSquash = async (repo: string, prepared: PreparedMerge, mergeOptions?: string) => {
  const { before, sourceSha, targetRef } = prepared;
  const temporary = await mkdtemp(join(tmpdir(), "pstdio-squash-tree-"));
  const checkout = join(temporary, "checkout");
  const metadata = join(temporary, "repository");
  const hooks = join(temporary, "hooks");
  try {
    await Promise.all([mkdir(checkout), mkdir(hooks)]);
    const [format, sourceObjects, attributes, settings] = await Promise.all([
      git(repo, ["rev-parse", "--show-object-format"]),
      git(repo, ["rev-parse", "--git-path", "objects"]),
      git(repo, ["rev-parse", "--git-path", "info/attributes"]),
      effectiveMergeSettings(repo),
    ]);
    await git(repo, ["init", "--bare", "--template=", `--object-format=${format}`, metadata]);
    await writeFile(join(metadata, "objects", "info", "alternates"), `${resolve(repo, sourceObjects)}\n`);
    const attributesPath = resolve(repo, attributes);
    if (existsSync(attributesPath)) {
      await mkdir(join(metadata, "info"), { recursive: true });
      await copyFile(attributesPath, join(metadata, "info", "attributes"));
    }
    const args = [
      `--git-dir=${metadata}`,
      `--work-tree=${checkout}`,
      "-c",
      "core.bare=false",
      "-c",
      `core.hooksPath=${hooks}`,
      "-c",
      "gc.auto=0",
      "-c",
      "maintenance.auto=false",
    ];
    if (mergeOptions) settings.push([`branch.${targetRef.slice("refs/heads/".length)}.mergeOptions`, mergeOptions]);
    const env: Record<string, string> = {
      GIT_COMMON_DIR: metadata,
      GIT_INDEX_FILE: join(metadata, "index"),
      GIT_CONFIG_COUNT: String(settings.length),
    };
    for (const [index, [key, value]] of settings.entries()) {
      env[`GIT_CONFIG_KEY_${index}`] = key;
      env[`GIT_CONFIG_VALUE_${index}`] = value;
    }
    const isolated = (...command: string[]) => git(checkout, [...args, ...command], { env });
    await isolated("symbolic-ref", "HEAD", targetRef);
    await isolated("update-ref", "--no-deref", targetRef, before);
    await isolated("read-tree", "-m", "-u", before);
    try {
      await isolated("merge", "--squash", sourceSha);
    } catch (error) {
      if (await isolated("ls-files", "--unmerged")) throw new WorkspaceMergeError("Merge conflict", { cause: error });
      throw error;
    }
    const tree = await isolated("write-tree");
    // Import only objects the squash created. A stopped process leaves no
    // branch or worktree registration in the user's repository.
    const pack = await gitBytes(checkout, [...args, "pack-objects", "--stdout", "--revs"], undefined, {
      env,
      stdin: `${tree}\n^${before}\n^${sourceSha}\n`,
    });
    await gitBytes(repo, ["unpack-objects", "-q"], undefined, { stdin: pack });
    return tree;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
};

const stageSquash = async (repo: string, prepared: PreparedMerge, verifyCheckout: () => Promise<void>) => {
  const { before, sourceSha, targetRef } = prepared;
  const branch = targetRef.slice("refs/heads/".length);
  const [mergeOptions, fastForward, verifySignatures] = await Promise.all([
    configured(repo, `branch.${branch}.mergeOptions`),
    configured(repo, "merge.ff"),
    configured(repo, "merge.verifySignatures", "bool"),
  ]);
  let tree =
    mergeOptions || fastForward || verifySignatures === "true"
      ? undefined
      : await git(repo, ["merge-tree", "--write-tree", before, sourceSha]).catch((error: unknown) => {
          if (!(error instanceof GitError)) throw error;
          if (error.exitCode === 1) throw new WorkspaceMergeError("Merge conflict", { cause: error });
          if (error.exitCode === 129) return undefined;
          throw error;
        });
  // Branch options and older Git use native squash in an owned temporary checkout.
  tree ??= await computeNativeSquash(repo, prepared, mergeOptions);
  await verifyCheckout();
  await protectIgnoredPaths(repo, before, tree);
  await git(repo, ["read-tree", "-m", "-u", before, tree]);
  return tree;
};

const nonInteractiveCommit = { GIT_EDITOR: ":" };

const writeMergeCommit = async (repo: string, prepared: PreparedMerge, stagedTree: string, subject: string) => {
  const temporary = await mkdtemp(join(tmpdir(), "pstdio-git-merge-"));
  const file = join(temporary, "COMMIT_EDITMSG");
  const env = { GIT_INDEX_FILE: join(temporary, "index") };
  try {
    await git(repo, ["read-tree", stagedTree], { env });
    try {
      await runHook(repo, "post-merge", ["1"], env).catch(() => {});
      const commitEnv = { ...env, ...nonInteractiveCommit };
      await runHook(repo, "pre-commit", [], commitEnv);
      await writeFile(file, `${subject}\n`, { mode: 0o600 });
      await runHook(repo, "prepare-commit-msg", [file, "message"], commitEnv);
      await runHook(repo, "commit-msg", [file], commitEnv);
      const message = (await readFile(file, "utf8")).trimEnd();
      if (!message) throw new WorkspaceMergeError("The Git commit message is empty.");
      await writeFile(file, `${message}\n\nPstdio-Merge: ${prepared.operation} ${prepared.sourceSha}\n`);
      const tree = await git(repo, ["write-tree"], { env });
      if (tree === (await git(repo, ["rev-parse", `${prepared.before}^{tree}`])))
        throw new WorkspaceMergeError("The squash has no changes to commit.");
      const sign = await configured(repo, "commit.gpgSign", "bool");
      const commitSha = await git(repo, [
        "commit-tree",
        tree,
        "-p",
        prepared.before,
        "-F",
        file,
        ...(sign === "true" ? ["-S"] : []),
      ]);
      await verifyWorkspaceMergeMarker(repo, { ...prepared, commitSha });
      return { ok: true, commitSha, tree } as const;
    } catch (error) {
      const tree = await git(repo, ["write-tree"], { env }).catch(() => undefined);
      return { ok: false, error, tree } as const;
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
};

const restoreStagedSquash = async (repo: string, before: string, stagedTree?: string, hookTree = stagedTree) => {
  if (stagedTree === undefined || hookTree === undefined) return;
  // Avoid overwriting changes made independently of the squash.
  if ((await git(repo, ["write-tree"])) !== stagedTree)
    throw new WorkspaceMergeError("The target index changed during the merge.");
  await protectIgnoredPaths(repo, hookTree, before);
  // A hook can stage its own edits in the private index before rejecting the commit.
  // Git's two-tree reset then protects changes that were never staged by the merge.
  if (hookTree !== stagedTree) await git(repo, ["read-tree", "-m", "-i", stagedTree, hookTree]);
  await git(repo, ["update-index", "--refresh"]).catch((error: unknown) => {
    if (!(error instanceof GitError) || error.exitCode !== 1) throw error;
  });
  await git(repo, ["read-tree", "-m", "-u", hookTree, before]);
};

export const mergeWorkspaceCommit = async (
  repo: string,
  branch: string,
  shorthand: string,
  receipt: {
    prepare: (input: PreparedMerge) => Promise<void>;
    prepareCommit: (input: CommittedMerge) => Promise<void>;
    discard: (operation: string, commitSha?: string) => Promise<void>;
  },
) => {
  if (await workInProgress(repo))
    throw new WorkspaceMergeError("Finish the Git operation already in progress before merging.");
  if (await git(repo, ["status", "--porcelain", "--untracked-files=all"]))
    throw new WorkspaceMergeError("Branch has uncommitted changes");
  const sourceSha = await git(repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
  const targetRef = await git(repo, ["symbolic-ref", "HEAD"]);
  const before = await git(repo, ["rev-parse", targetRef]);
  const operation = crypto.randomUUID();
  const prepared = { operation, sourceSha, before, targetRef };
  const targetUnchanged = async () =>
    (await git(repo, ["symbolic-ref", "HEAD"]).catch(() => undefined)) === targetRef &&
    (await git(repo, ["rev-parse", "HEAD"]).catch(() => undefined)) === before;
  const verifyCheckout = async () => {
    if (
      !(await targetUnchanged()) ||
      (await workInProgress(repo)) ||
      (await git(repo, ["status", "--porcelain", "--untracked-files=all"]))
    )
      throw new WorkspaceMergeError("The target checkout changed while preparing the merge. Try again.");
  };
  await receipt.prepare(prepared);
  try {
    await verifyCheckout();
  } catch (error) {
    await receipt.discard(operation);
    throw error;
  }

  const subject = `workspace(${shorthand}): squash merge`;
  let commitSha: string | undefined;
  let stagedTree: string | undefined;
  let hookTree: string | undefined;
  try {
    stagedTree = await stageSquash(repo, prepared, verifyCheckout);
    const candidate = await writeMergeCommit(repo, prepared, stagedTree, subject);
    hookTree = candidate.tree;
    if (!candidate.ok) throw candidate.error;
    commitSha = candidate.commitSha;
    await receipt.prepareCommit({ ...prepared, commitSha });
    if (!(await targetUnchanged()) || (await workInProgress(repo)))
      throw new WorkspaceMergeError(
        "The target checkout changed while preparing the merge. Inspect it before retrying.",
      );
    if ((await git(repo, ["write-tree"])) !== stagedTree)
      throw new WorkspaceMergeError(
        "The target index changed during the merge. Inspect staged changes before retrying.",
      );
    // Publish the commit only after the index reflects changes staged by hooks.
    if (candidate.tree !== stagedTree) {
      await git(repo, ["read-tree", "-m", "-i", stagedTree, candidate.tree]);
      stagedTree = candidate.tree;
    }
    await git(repo, ["update-ref", "--no-deref", "-m", `commit: ${subject}`, targetRef, commitSha, before]);
  } catch (error) {
    if (commitSha && (await workspaceMergeOnTarget(repo, { ...prepared, commitSha })))
      return { ...prepared, commitSha };
    if (!(await targetUnchanged()) || (await workInProgress(repo)))
      throw new WorkspaceMergeError("The target checkout changed during the merge. Inspect it before retrying.", {
        cause: error,
      });
    await receipt.discard(operation, commitSha);
    await restoreStagedSquash(repo, before, stagedTree, hookTree).catch(() => {
      throw new WorkspaceMergeError(
        "Git could not complete the squash merge. Inspect staged changes before retrying.",
        {
          cause: error,
        },
      );
    });
    const reason = "Git could not complete the squash merge. Resolve the Git error before retrying.";
    throw new WorkspaceMergeError(error instanceof WorkspaceMergeError ? error.message : reason, { cause: error });
  }
  await runHook(repo, "post-commit", [], nonInteractiveCommit).catch(() => {});
  return { ...prepared, commitSha };
};

export const verifyWorkspaceMergeMarker = async (repo: string, expected: CommittedMerge) => {
  const message = await git(repo, ["show", "-s", "--format=%B", expected.commitSha]);
  const markers = [...message.matchAll(/^Pstdio-Merge: ([0-9a-f-]{36}) ([0-9a-f]{40}|[0-9a-f]{64})$/gm)];
  const marker = markers.length === 1 ? markers[0] : undefined;
  if (marker?.[1] !== expected.operation || marker?.[2] !== expected.sourceSha)
    throw new WorkspaceMergeError("The commit does not match the stored workspace merge receipt.");
};

export const workspaceMergeOnTarget = (repo: string, expected: Pick<CommittedMerge, "commitSha" | "targetRef">) =>
  git(repo, ["merge-base", "--is-ancestor", expected.commitSha, expected.targetRef]).then(
    () => true,
    () => false,
  );
