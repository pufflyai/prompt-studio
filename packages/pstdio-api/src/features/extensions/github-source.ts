import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import {
  type GitHubInspection,
  type GithubInstall,
  type InspectGitHub,
  inspectGitHubSchema,
} from "pstdio-api-contracts";
import { getExtensionApiVersionError, readPackageManifest, readPackageManifestMetadata } from "pstdio-extensions";
import { gitBytes, SourceError, tooLarge, withGitHubTree } from "./github-git";

interface Entry {
  path: string;
  mode: string;
  oid: string;
}
const ignored = new Set(["node_modules", ".git", ".cache", ".turbo", ".next", ".nx"]);
const list = async (repo: string, commit: string, path: string | undefined, signal: AbortSignal, exact?: string) => {
  const prefix = path && path !== "." ? `${path}/` : "";
  const target = exact ?? prefix;
  const raw = await gitBytes(repo, signal, [
    "ls-tree",
    exact ? "-z" : "-rz",
    commit,
    "--",
    ...(target ? [target] : []),
  ]);
  const entries: Entry[] = [];
  let tree: string;
  try {
    tree = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    throw new SourceError("Repository contains a filename that is not UTF-8. Choose a specific folder.");
  }
  for (const record of tree.split("\0")) {
    if (!record) continue;
    const tab = record.indexOf("\t");
    const [mode, , oid] = record.slice(0, tab).split(" ");
    const name = record.slice(tab + 1);
    if (!name.startsWith(prefix) || name.split("/").some((part) => ignored.has(part))) continue;
    if (entries.length >= 50000) throw tooLarge();
    entries.push({ path: name, mode, oid });
  }
  return entries;
};
const regular = (e: Entry) => e.mode === "100644" || e.mode === "100755";

const blobs = async (repo: string, entries: Entry[], signal: AbortSignal, limit: number) => {
  if (!entries.length) return [];
  const input = entries.map((e) => `${e.oid}\n`).join("");
  // Fetch missing objects in one round trip. cat-file otherwise lazy-fetches each blob separately.
  if ((await gitBytes(repo, signal, ["rev-parse", "--is-bare-repository"])).toString().trim() === "true")
    await gitBytes(
      repo,
      signal,
      ["fetch", "--no-tags", "--no-write-fetch-head", "--filter=blob:none", "--stdin", "origin"],
      input,
    );
  const data = await gitBytes(repo, signal, ["cat-file", "--batch", "--buffer"], input, limit);
  let offset = 0;
  return entries.map(({ oid }) => {
    const next = data.indexOf(10, offset);
    const [hash, kind, length] = data.toString("ascii", offset, next).split(" ");
    const size = Number(length);
    offset = next + 1;
    if (hash !== oid || kind !== "blob" || !Number.isSafeInteger(size) || size < 0 || offset + size >= data.length)
      throw new SourceError("Incomplete GitHub source. Retry the download.");
    const result = data.subarray(offset, offset + size);
    offset += size + 1;
    return result;
  });
};

const dependencyIssue = (json: string) => {
  const pkg = JSON.parse(json);
  for (const field of ["dependencies", "optionalDependencies", "devDependencies", "peerDependencies"]) {
    for (const spec of Object.values(pkg[field] ?? {})) {
      if (typeof spec !== "string") continue;
      const path = spec.replace(/^(?:link|file):/i, "");
      if (
        /^workspace:/i.test(spec) ||
        /^(?:[/\\]|~[/\\]|[a-z]:[/\\])/i.test(path) ||
        path.split(/[/\\]/).includes("..")
      )
        return "Package sibling workspaces and local dependencies inside the selected extension folder before installing.";
    }
  }
};
export const inspectTree = async (repo: string, commit: string, path: string | undefined, signal: AbortSignal) => {
  const file = path ? posix.join(path, "package.json") : undefined;
  const entries = (await list(repo, commit, path, signal, file)).filter(regular);
  const names = new Set(entries.map((e) => e.path));
  const manifests = entries.filter(
    (e) => posix.basename(e.path) === "package.json" && (!path || posix.dirname(e.path) === path),
  );
  if (manifests.length > 256) throw tooLarge();
  const contents = await blobs(repo, manifests, signal, 4 * 1024 * 1024);
  const candidates: GitHubInspection["candidates"] = [];
  for (const [index, entry] of manifests.entries()) {
    const folder = posix.dirname(entry.path);
    if (!inspectGitHubSchema.shape.path.safeParse(folder).success) continue;
    let main = "";
    const { manifest, diagnostics } = readPackageManifestMetadata(folder, {
      json: contents[index].toString(),
      hasFile: (relative) => {
        main = posix.join(folder, relative);
        return path ? main.length <= 4096 && !main.includes("\0") : names.has(main);
      },
    });
    if (!manifest) {
      if (path)
        throw new SourceError(
          diagnostics.find((d) => d.severity === "error")?.message ?? "Invalid extension manifest.",
        );
      continue;
    }
    if (path && !(await list(repo, commit, path, signal, main)).some((entry) => entry.path === main && regular(entry)))
      throw new SourceError("The extension entry is missing or is not a regular file.");
    const { id, displayName, name, version, enginesPstdio, extensionPack } = manifest;
    candidates.push({
      path: folder,
      id,
      displayName: displayName ?? name,
      version,
      enginesPstdio,
      extensionPack,
      scope: manifest.pstdio?.scope ?? "user",
      incompatibleReason:
        getExtensionApiVersionError(name, enginesPstdio) ?? dependencyIssue(contents[index].toString()),
    });
  }
  if (path && !candidates.length) throw new SourceError("No extension package.json in that folder. Check the path.");
  return candidates;
};

export const inspectGitHub = (input: InspectGitHub, outer?: AbortSignal) =>
  withGitHubTree(input, outer, async (repo, commit, signal) => ({
    url: input.url,
    commit,
    candidates: await inspectTree(repo, commit, input.path, signal),
  }));

export const materializeTree = async (
  repo: string,
  commit: string,
  path: string,
  dest: string,
  signal: AbortSignal,
) => {
  const entries = await list(repo, commit, path, signal);
  const files = entries.map((e) => {
    const name = path === "." ? e.path : e.path.slice(path.length + 1);
    if (
      !regular(e) ||
      !name ||
      name.split("/").some((part) => !part || /[. ]$/.test(part) || /[\\:]/.test(part) || /^\.git$/i.test(part))
    )
      throw new SourceError(
        "The package contains a link, submodule or unsupported file path. Choose a self-contained folder.",
      );
    return join(dest, name);
  });
  const contents = await blobs(repo, entries, signal, 64 * 1024 * 1024);
  for (const [index, file] of files.entries()) {
    signal.throwIfAborted();
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents[index], { flag: "wx", mode: entries[index].mode === "100755" ? 0o755 : 0o644 });
  }
};
export const prepareGitHub = async (source: GithubInstall, dir: string, outer?: AbortSignal) =>
  withGitHubTree(
    { url: source.url, ref: { kind: "commit", value: source.commit } },
    outer,
    async (repo, commit, signal) => {
      const path = join(dir, "selected");
      await materializeTree(repo, commit, source.path, path, signal);
      const { manifest, diagnostics } = readPackageManifest(path);
      if (!manifest || manifest.id !== source.expectedId)
        throw new SourceError(diagnostics[0]?.message ?? "The package identity has changed. Inspect it again.");
      const issue = dependencyIssue(await Bun.file(join(path, "package.json")).text());
      if (issue) throw new SourceError(issue);
      return { path, ref: `${source.url}@${commit}#${source.path}` };
    },
  );
