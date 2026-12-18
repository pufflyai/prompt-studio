import { existsSync, type FSWatcher, watch } from "node:fs";
import { basename, dirname } from "node:path";
import { dependencyManifests, knownRequirements, observeRequirements } from "./live-source-health";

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

  const subscribe = (dir: string) => {
    const interests = new Map<string, Set<string>>();
    try {
      const watcher = watch(dir, { persistent: false }, (event, file) => {
        if (event !== "rename") return;
        for (const [path, names] of interests) if (!file || names.has(file)) schedule(path);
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
      let next = manifest;
      while (!existsSync(dirname(next)) && next !== dirname(next)) next = dirname(next);
      follow(path, next);
      // Package managers may unlink the package directory as a unit.
      if (next === manifest) follow(path, dirname(manifest));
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
