import path from "node:path";
import { normalizePath, type Plugin } from "vite";

interface ImportGraph {
  getModuleInfo: (id: string) => { importedIds: readonly string[] } | null;
}

const staticImports = (entry: string, graph: ImportGraph) => {
  const reachable = new Set([entry]);
  for (const id of reachable) {
    for (const child of graph.getModuleInfo(id)?.importedIds ?? []) reachable.add(child);
  }
  return reachable;
};

// Keep each layer together. Splitting a library at an arbitrary byte
// threshold can create static import cycles between its own modules.
const layer = (id: string, source: string) => {
  const path = normalizePath(id);
  if (/\/node_modules\/@(?:chakra-ui|ark-ui|zag-js|emotion|pandacss)\//.test(path)) return "design-system";
  if (path.includes("/ui/dist/")) return "ui";
  if (path.endsWith("/lib/icon-sprite-registry.ts")) return "libraries";
  if (path.startsWith(`${source}/workbench/model/`) || path.includes("/locales/")) return "model";
  if (path.startsWith(`${source}/`)) return "workbench";
  return "libraries";
};

// Combine small shared modules used by the workbench. Preserve the independent
// login entry. Large modules can have their own lazy consumers and cache keys.
export const createWorkbenchChunks = (): Plugin => {
  let main: string;
  let source: string;
  let workbench: Set<string> | undefined;
  return {
    name: "workbench-chunks",
    apply: "build",
    configResolved(config) {
      source = normalizePath(path.resolve(config.root, "src"));
      main = normalizePath(path.resolve(config.root, "src/main.tsx"));
    },
    buildStart() {
      workbench = undefined;
    },
    config() {
      const group = {
        debugName: "workbench",
        minShareCount: 2,
        maxModuleSize: 384 * 1024,
        includeDependenciesRecursively: false,
        name(id: string, graph: ImportGraph) {
          if (!workbench) {
            workbench = staticImports(main, graph);
            workbench.delete(main);
          }
          return workbench.has(id) ? layer(id, source) : null;
        },
      };
      return {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  {
                    name: "session",
                    tags: ["$initial"],
                    minShareCount: 2,
                    priority: 1,
                    includeDependenciesRecursively: false,
                  },
                  group,
                ],
              },
            },
          },
        },
      };
    },
  };
};
