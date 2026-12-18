import { type FSWatcher, readdirSync, watch } from "node:fs";
import { basename, dirname, join } from "node:path";

// Share shallow watches across a checkout. Never traverse the dependency tree
// or treat a workspace install as a source edit that needs to be adopted.
export const createHoistedDependencyWatcher = (
  changed: (path: string) => Promise<void>,
  report: (error: unknown) => void,
) => {
  const running = new Set<Promise<void>>();
  const roots = new Map<string, { sources: Set<string>; close: () => void }>();
  const observe = (repo: string) => {
    const sources = new Set<string>();
    const modules = join(repo, "node_modules");
    const handles: FSWatcher[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const close = () => {
      clearTimeout(timer);
      for (const handle of handles.splice(0)) handle.close();
    };
    const subscribe = (dir: string) => {
      const handle = watch(dir, { persistent: false }, (event, file) => {
        if (!handles.includes(handle) || event !== "rename" || (dir === repo && file && file !== "node_modules"))
          return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          close();
          attach();
          for (const path of sources) {
            const work = changed(path)
              .catch(report)
              .finally(() => running.delete(work));
            running.add(work);
          }
        }, 100);
      });
      handle.on("error", report);
      handles.push(handle);
    };
    const attach = () => {
      try {
        subscribe(repo);
        subscribe(modules);
        for (const entry of readdirSync(modules, { withFileTypes: true }))
          if (entry.name.startsWith("@") && entry.isDirectory()) subscribe(join(modules, entry.name));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") report(error);
      }
    };
    attach();
    return { sources, close };
  };
  return {
    refresh(paths: string[]) {
      for (const root of roots.values()) root.sources.clear();
      for (const path of paths) {
        const owner = dirname(dirname(path));
        if (basename(owner) !== ".pstdio") continue;
        const repo = dirname(owner);
        const root = roots.get(repo) ?? observe(repo);
        roots.set(repo, root);
        root.sources.add(path);
      }
      for (const [repo, root] of roots)
        if (!root.sources.size) {
          root.close();
          roots.delete(repo);
        }
    },
    async dispose() {
      for (const root of roots.values()) root.close();
      roots.clear();
      await Promise.allSettled(running);
    },
  };
};
