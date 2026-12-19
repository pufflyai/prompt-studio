import { existsSync, type FSWatcher, watch } from "node:fs";
import { basename, dirname, join } from "node:path";
import { dependencyManifests, knownRequirements, observeRequirements } from "./live-source-health";

// Include the package, its optional scope and node_modules itself. If a
// directory is missing, subscribe at the nearest existing parent.
function* watchedEntries(manifest: string, scoped: boolean) {
  const parent = dirname(dirname(manifest));
  const modules = scoped ? dirname(parent) : parent;
  let entry = modules;
  while (!existsSync(dirname(entry)) && entry !== dirname(entry)) entry = dirname(entry);
  yield entry;
  if (!existsSync(modules)) return;
  for (let target = manifest; target !== modules; target = dirname(target)) {
    if (existsSync(dirname(target))) yield target;
  }
}

// Share shallow native subscriptions, including for partially installed scoped
// packages. Follow only declared package paths, never scan a node_modules tree.
export const createHoistedDependencyWatcher = (
  changed: (path: string) => Promise<void>,
  report: (error: unknown) => void,
) => {
  const running = new Set<Promise<void>>();
  const handles = new Map<string, { watcher: FSWatcher; interests: Map<string, Set<string>> }>();
  const sources = new Map<string, { names: string[]; timer?: ReturnType<typeof setTimeout> }>();

  const schedule = (path: string) => {
    const source = sources.get(path);
    if (!source) return;
    clearTimeout(source.timer);
    source.timer = setTimeout(() => {
      bind(path, source.names);
      const work = changed(path)
        .catch(report)
        .finally(() => running.delete(work));
      running.add(work);
    }, 100);
  };

  // Native watches follow the old inode across a rename. Retire only the
  // affected branch, even if a replacement already exists at the same path.
  const detach = (dir: string) => {
    const handle = handles.get(dir);
    if (!handle) return;
    handles.delete(dir);
    handle.watcher.close();
    for (const [path, names] of handle.interests) {
      schedule(path);
      for (const name of names) detach(join(dir, name));
    }
  };

  const renamed = (dir: string, file: string | null, interests: Map<string, Set<string>>) => {
    // On Windows, removing a watched directory can repeatedly report its
    // own absolute path while the parent only reports a change.
    if (file === dir) return detach(dir);
    for (const [path, names] of interests) {
      if (file && !names.has(file)) continue;
      schedule(path);
      for (const name of file ? [file] : names) detach(join(dir, name));
    }
  };

  const subscribe = (dir: string) => {
    const interests = new Map<string, Set<string>>();
    try {
      const watcher = watch(dir, { persistent: false }, (event, file) => {
        if (event !== "rename" || handles.get(dir)?.watcher !== watcher) return;
        renamed(dir, file, interests);
      });
      watcher.on("error", report);
      const handle = { watcher, interests };
      handles.set(dir, handle);
      return handle;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") report(error);
    }
  };

  const follow = (path: string, target: string) => {
    const dir = dirname(target);
    const handle = handles.get(dir) ?? subscribe(dir);
    if (!handle) return;
    const names = handle.interests.get(path) ?? new Set<string>();
    names.add(basename(target));
    handle.interests.set(path, names);
  };

  const followPackage = (path: string, name: string) => {
    for (const manifest of dependencyManifests(path, name)) {
      for (const entry of watchedEntries(manifest, name.startsWith("@"))) follow(path, entry);
      if (existsSync(manifest)) break;
    }
  };

  const bind = (path: string, names: string[]) => {
    for (const handle of handles.values()) handle.interests.delete(path);
    for (const name of names) followPackage(path, name);
    for (const [dir, handle] of handles)
      if (!handle.interests.size) {
        handle.watcher.close();
        handles.delete(dir);
      }
  };

  const observe = (path: string, names: string[]) => {
    const source = sources.get(path);
    if (!source || source.names === names) return;
    source.names = names;
    bind(path, names);
  };
  const unsubscribe = observeRequirements(observe);
  return {
    refresh(paths: string[]) {
      const current = new Set(paths);
      for (const [path, source] of sources)
        if (!current.has(path)) {
          clearTimeout(source.timer);
          sources.delete(path);
          bind(path, []);
        }
      for (const path of current)
        if (!sources.has(path)) {
          sources.set(path, { names: [] });
          const cached = knownRequirements(path);
          if (cached) observe(path, cached);
        }
    },
    async dispose() {
      unsubscribe();
      for (const source of sources.values()) clearTimeout(source.timer);
      sources.clear();
      for (const handle of handles.values()) handle.watcher.close();
      handles.clear();
      await Promise.allSettled(running);
    },
  };
};
