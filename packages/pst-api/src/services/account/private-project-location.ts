import { lstat, opendir } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { canonicalWorkspacePath } from "../../features/workspaces/workspace-directory-paths";
import { AccountRequestError } from "./account-errors";
import { readPrivateFile, serializeNativeWrite } from "./private-file";
import { emptyPrivateManifest, privateManifestSchema } from "./private-project-manifest";

export const privateProjectsRoot = (accountFile: string) => resolve(`${accountFile}.private-projects`);
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
const exists = (path: string) =>
  lstat(path).then(
    () => true,
    (error: unknown) => {
      if (!missing(error)) throw error;
      return false;
    },
  );

const inside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
};

const unresolvedManifest = async (path: string) => {
  try {
    const state = await readPrivateFile(path, privateManifestSchema, emptyPrivateManifest());
    return state.decisionRequired || state.entries.length > 0;
  } catch {
    return true;
  }
};

const hasUnsettledPrivateData = async (path: string, depth: number): Promise<boolean> => {
  const directory = await opendir(path).catch((error: unknown) => {
    if (!missing(error)) throw error;
  });
  if (!directory) return false;
  for await (const entry of directory) {
    if (depth && entry.isDirectory()) {
      if (await hasUnsettledPrivateData(join(path, entry.name), depth - 1)) return true;
    } else if (
      entry.name !== "manifest.json" ||
      !entry.isFile() ||
      (await unresolvedManifest(join(path, entry.name)))
    ) {
      return true;
    }
  }
  return false;
};

export const withPrivateWorkspaceRoot = <Result>(
  accountFile: string,
  root: string | null | undefined,
  bind: () => Promise<Result>,
) => {
  if (!root) return bind();
  return serializeNativeWrite(privateProjectsRoot(accountFile), async () => {
    const [workspace, privateRoot] = await Promise.all([
      canonicalWorkspacePath(root),
      canonicalWorkspacePath(privateProjectsRoot(accountFile)),
    ]);
    if (
      inside(privateRoot, workspace) ||
      (inside(workspace, privateRoot) && (await hasUnsettledPrivateData(privateRoot, 2)))
    )
      throw new AccountRequestError(
        "Choose a workspace folder that does not contain this device's private project data.",
      );
    return bind();
  });
};

export const withPrivateStorageWrite = <Result>(
  accountFile: string,
  target: string,
  workspaceRoots: (() => Promise<string[]>) | undefined,
  write: () => Promise<Result>,
) =>
  serializeNativeWrite(privateProjectsRoot(accountFile), async () => {
    const path = await canonicalWorkspacePath(target);
    const blocked = () =>
      new AccountRequestError(
        "Move the Prompt Studio state folder outside the shared project tree to save private data.",
      );
    for (const root of (await workspaceRoots?.()) ?? []) {
      if (inside(await canonicalWorkspacePath(root), path)) throw blocked();
    }
    for (let folder = path; ; folder = dirname(folder)) {
      if ((await exists(join(folder, ".git"))) || (await exists(join(folder, ".pstdio", "config.json"))))
        throw blocked();
      if (dirname(folder) === folder) break;
    }
    return write();
  });
