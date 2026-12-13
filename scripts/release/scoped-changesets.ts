import { open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import getReleasePlan from "@changesets/get-release-plan";
import { readWorkspacePackages } from "../ci/workspace-packages";
import { alignReleaseBaseline } from "./align-release-baseline";

const changesetBin = Bun.resolveSync("@changesets/cli/bin.js", import.meta.dir);

export const coreReleasePackages = async (root: string) => {
  const { fixed } = (await Bun.file(join(root, ".changeset/config.json")).json()) as { fixed: string[][] };
  if (fixed.length !== 1 || !fixed[0]?.includes("pstdio")) throw new Error("Missing the fixed app release group.");
  return new Set(fixed[0]);
};

const partitionNote = (text: string, packages: ReadonlySet<string>, file: string) => {
  const opening = /^\uFEFF?---(\r?\n)/.exec(text);
  const closing = opening && /^---(?=\r?$)/m.exec(text.slice(opening[0].length));
  if (!opening || !closing) throw new Error(`Invalid changeset frontmatter in ${file}.`);
  const newline = opening[1]!;
  const start = opening[0].length;
  const end = start + closing.index;
  const chosen: string[] = [];
  const retained: string[] = [];
  for (const line of text.slice(start, end).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = /^"([^"]+)": (patch|minor|major)$/.exec(line);
    if (!match) throw new Error(`Invalid changeset entry in ${file}: ${line}`);
    (packages.has(match[1]!) ? chosen : retained).push(line);
  }
  const format = (entries: string[]) =>
    [text.slice(0, start - newline.length), ...entries, text.slice(end)].join(newline);
  if (!chosen.length) return { selected: undefined, remainder: text };
  if (!retained.length) return { selected: text, remainder: undefined };
  return { selected: format(chosen), remainder: format(retained) };
};

const restoreFile = async ({ path, content }: { path: string; content?: string }) => {
  if (content === undefined) {
    await rm(path, { force: true });
    return;
  }
  if (!(await Bun.file(path).exists()) || (await readFile(path, "utf8")) !== content) await Bun.write(path, content);
};

const restoreFiles = async (files: Parameters<typeof restoreFile>[0][], cause?: unknown) => {
  const results = await Promise.allSettled(files.map(restoreFile));
  const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  if (failures.length) throw new AggregateError(failures, "Could not restore release files.", { cause });
};

type SyntheticNote = { name: string; content: string };

const projectNotes = async (
  directory: string,
  packages: ReadonlySet<string>,
  consume: boolean,
  run: () => Promise<void>,
) => {
  const notes = await Promise.all(
    (await readdir(directory, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "README.md")
      .map(async (entry) => {
        const path = join(directory, entry.name);
        const original = await readFile(path, "utf8");
        return { path, original, ...partitionNote(original, packages, entry.name) };
      }),
  );
  let completed = false;
  try {
    for (const note of notes) {
      if (note.selected !== note.original) await restoreFile({ path: note.path, content: note.selected });
    }
    await run();
    completed = true;
  } finally {
    await restoreFiles(
      notes.map(({ path, selected, remainder, original }) => ({
        path,
        content: completed && consume && selected !== undefined ? remainder : original,
      })),
    );
  }
};

const withScopedNotes = async (
  root: string,
  packages: ReadonlySet<string>,
  consume: boolean,
  run: (signal: AbortSignal) => Promise<void>,
  synthetic?: SyntheticNote,
) => {
  const directory = join(root, ".changeset");
  const lockPath = join(directory, ".scoped-release.lock");
  const lock = await open(lockPath, "wx").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST") throw new Error(`Another version command is using this checkout (${lockPath}).`);
    throw error;
  });
  const controller = new AbortController();
  const interrupt = () => controller.abort(new Error("Release versioning was interrupted."));
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  const version = () => run(controller.signal);
  try {
    if (!synthetic) return await projectNotes(directory, packages, consume, version);
    const notePath = join(directory, synthetic.name);
    await writeFile(notePath, synthetic.content, { flag: "wx" });
    try {
      await projectNotes(directory, packages, consume, version);
    } finally {
      await rm(notePath, { force: true });
    }
  } finally {
    try {
      await lock.close();
      await rm(lockPath, { force: true });
    } finally {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
    }
  }
};

export const runVersionCommand = async (cwd: string, args: string[], signal: AbortSignal) => {
  signal.throwIfAborted();
  const child = Bun.spawn([process.execPath, ...args], { cwd, stdout: "inherit", stderr: "inherit", signal });
  const exit = await child.exited;
  signal.throwIfAborted();
  if (exit !== 0) throw new Error(`bun ${args.join(" ")} failed.`);
};

const scopedPlan = async (root: string, packages: ReadonlySet<string>) => {
  const plan = await getReleasePlan(root);
  const outside = plan.releases
    .filter(({ name, type }) => type !== "none" && !packages.has(name))
    .map(({ name }) => name);
  if (outside.length) throw new Error(`Changesets requires additional package releases: ${outside.join(", ")}.`);
  return plan;
};

export const scopedChangesetStatus = (root: string, packages: ReadonlySet<string>, output: string) =>
  withScopedNotes(root, packages, false, async (signal) => {
    signal.throwIfAborted();
    if (process.env.PSTDIO_STABLE_TAG) await alignReleaseBaseline(root, process.env.PSTDIO_STABLE_TAG);
    const plan = await scopedPlan(root, packages);
    signal.throwIfAborted();
    const releases = plan.releases.filter(({ type }) => type !== "none");
    await Bun.write(resolve(root, output), JSON.stringify({ ...plan, releases }, null, 2));
  });

const restoreReleaseOutputsOnFailure = async (
  root: string,
  packages: ReadonlySet<string>,
  run: () => Promise<void>,
) => {
  const paths = [".changeset/pre.json", "package.json", "bun.lock"];
  for (const { name, dir } of readWorkspacePackages(root)) {
    // Changesets can update the dependency ranges of a workspace without bumping its version.
    paths.push(join(dir, "package.json"));
    if (packages.has(name)) paths.push(join(dir, "CHANGELOG.md"));
  }
  const originals = await Promise.all(
    paths.map(async (relative) => {
      const path = join(root, relative);
      const file = Bun.file(path);
      return { path, content: (await file.exists()) ? await readFile(path, "utf8") : undefined };
    }),
  );
  try {
    await run();
  } catch (error) {
    await restoreFiles(originals, error);
    throw error;
  }
};

export const versionScopedChangesets = (
  root: string,
  packages: ReadonlySet<string>,
  {
    snapshotArgs,
    requireEveryPackage = false,
    prepare,
    finish,
    synthetic,
  }: {
    snapshotArgs?: string[];
    requireEveryPackage?: boolean;
    prepare?: () => void | Promise<void>;
    finish?: (signal: AbortSignal) => Promise<void>;
    synthetic?: SyntheticNote;
  } = {},
) =>
  withScopedNotes(
    root,
    packages,
    snapshotArgs === undefined,
    (signal) =>
      restoreReleaseOutputsOnFailure(root, packages, async () => {
        signal.throwIfAborted();
        await prepare?.();
        const plan = await scopedPlan(root, packages);
        const versioned = new Set(plan.releases.filter(({ type }) => type !== "none").map(({ name }) => name));
        if (requireEveryPackage) {
          const missing = [...packages].filter((name) => !versioned.has(name));
          if (missing.length) throw new Error(`No pending release for: ${missing.join(", ")}.`);
        }
        if (versioned.size) {
          await runVersionCommand(root, [changesetBin, "version", ...(snapshotArgs ?? [])], signal);
        }
        signal.throwIfAborted();
        await finish?.(signal);
        signal.throwIfAborted();
      }),
    synthetic,
  );

if (import.meta.main) {
  const [operation, output] = Bun.argv.slice(2);
  const root = process.cwd();
  const packages = await coreReleasePackages(root);
  if (operation === "status" && output) await scopedChangesetStatus(root, packages, output);
  else if (operation === "version" && !output) await versionScopedChangesets(root, packages);
  else throw new Error("Choose status <output> or version.");
}
