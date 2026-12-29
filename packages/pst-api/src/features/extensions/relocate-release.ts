import { access, cp, lstat, open, readFile, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { InstalledRelease } from "pst-db-migration/backup";
import type { PreparedExtensionRevision } from "pst-extensions";
import { revisionDigest } from "pst-extensions/prepared-cache";

const cache = join("cache", "extension-revisions");
const runtime = ".pstdio-release-runtime.mjs";
const pointer = (stage: string, source: string) =>
  join(stage, cache, "accepted", `${revisionDigest(resolve(source))}.json`);

async function writeStaged(path: string, contents: string, exclusive = false) {
  const file = await open(path, exclusive ? "wx" : "w", 0o600);
  try {
    await file.writeFile(contents);
    await file.sync();
  } finally {
    await file.close();
  }
}

async function relocateRevision(stage: string, ready: string, revision: PreparedExtensionRevision) {
  const { id, packagePath, manifest } = revision;
  const folder = join(cache, "revisions", id);
  const root = join(stage, folder);

  const bundle = JSON.parse(await readFile(join(root, "release-bundle.json"), "utf8"));
  const views = Object.entries(revision.webviews ?? {});
  if (
    bundle.extensionId !== manifest.id ||
    bundle.version !== manifest.version ||
    !Array.isArray(bundle.webviews) ||
    bundle.webviews.length !== views.length
  )
    throw Error("Unexpected release bundle");
  const next = join(ready, folder, "package");
  const updated = structuredClone(revision);
  updated.packagePath = next;
  updated.entryPath = join(next, runtime);
  for (const [name, view] of views) {
    const index = bundle.webviews.indexOf(name);
    const relative = join("webviews", String(index));
    if (index < 0 || view.distDir !== join(dirname(packagePath), relative)) throw Error("Unexpected release webview");
    await access(join(root, relative, "module.js"));
    updated.webviews![name]!.distDir = join(ready, folder, relative);
  }

  const warmed = join(root, "warmed-release.json");
  const hasSource = await Bun.file(warmed).exists();
  if (hasSource) {
    const saved = await Bun.file(warmed).json();
    if (saved.sourceSha256 !== bundle.sourceSha256 || !isDeepStrictEqual(saved.revision, revision))
      throw Error("Unexpected warmed release");
    await writeStaged(warmed, JSON.stringify({ ...saved, revision: updated }));
  }
  await access(join(root, "package", "package.json"));
  const entry = join(root, "package", runtime);
  const original = await readFile(entry, "utf8");
  const literal = (path: string) => JSON.stringify(path).slice(1, -1);
  const script = original
    .replaceAll(pathToFileURL(packagePath).href, () => pathToFileURL(next).href)
    .replaceAll(literal(packagePath), () => literal(next));
  await writeStaged(entry, script);
  return { revision, updated, hasSource };
}

// Only the runtime is shared. Each install has its own receipt and editable source.
export function createReleaseRelocator() {
  const revisions = new Map<string, Awaited<ReturnType<typeof relocateRevision>>>();
  // The converter verifies the final editable source before publishing the home.
  // Read only staged files. Paths in the old receipt are data, never read targets.
  return async function relocateRelease(stage: string, ready: string, source: InstalledRelease, destination: string) {
    const old = pointer(stage, source.source_path);
    const bytes = await readFile(old, "utf8").catch((error) => {
      if (error.code === "ENOENT") throw Error("Missing accepted release receipt in the backup", { cause: error });
      throw error;
    });
    const { verifiedInstall, ...revision }: PreparedExtensionRevision = JSON.parse(bytes);
    if (!revision.prebuiltRelease) return;
    const { id, packagePath, manifest } = revision;
    const folder = join(cache, "revisions", id);
    if (
      !/^(?:[a-f0-9]{16}|[a-f0-9]{64})$/.test(id) ||
      !isAbsolute(packagePath) ||
      resolve(packagePath) !== packagePath ||
      !packagePath.endsWith(sep + join(folder, "package")) ||
      revision.entryPath !== join(packagePath, runtime) ||
      revision.sourceHash !== source.source_hash ||
      verifiedInstall?.sourcePath !== source.source_path ||
      verifiedInstall.ref !== source.source_ref ||
      canonicalExtensionId(manifest.id) !== canonicalExtensionId(source.extension_id) ||
      manifest.version !== source.version
    )
      throw Error("Published runtime does not match the installed extension");

    let shared = revisions.get(id);
    if (!shared) {
      shared = await relocateRevision(stage, ready, revision);
      revisions.set(id, shared);
    } else if (!isDeepStrictEqual(shared.revision, revision)) {
      throw Error("Conflicting receipts for a shared release");
    }
    if (shared.hasSource) {
      // A project-scoped install can have its only backed-up source inside
      // this verified revision. Never replace a supplied checkout or consult
      // an absolute path from the previous home.
      const installation = join(stage, "extensions", basename(destination));
      const existing = await lstat(installation).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (!existing)
        await cp(join(stage, folder, "editable-source"), installation, {
          recursive: true,
          force: false,
          errorOnExist: true,
        });
    }
    const target = pointer(stage, destination);
    await writeStaged(
      target,
      JSON.stringify({ ...shared.updated, verifiedInstall: { ...verifiedInstall, sourcePath: destination } }),
      true,
    );
    await unlink(old);
    if (process.platform !== "win32") {
      const accepted = await open(dirname(target), "r");
      try {
        await accepted.sync();
      } finally {
        await accepted.close();
      }
    }
  };
}
