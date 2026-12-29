import path from "node:path";
import { normalizePath, type Plugin } from "vite";

// Authentication and the workbench import start together on every dashboard page.
// Discover just the workbench's static dependencies when parsing the document.
export const createWorkbenchPreload = (): Plugin => {
  let main: string;
  let base: string;
  const startup = new Set<string>();
  return {
    name: "workbench-preload",
    apply: "build",
    configResolved(config) {
      main = normalizePath(path.resolve(config.root, "src/main.tsx"));
      base = config.base;
    },
    buildStart() {
      startup.clear();
    },
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        // Vite adds preload tables during generation. Measure the final JS, including
        // those tables, and skip views that load only on demand.
        const limit = 1_000_000;
        let total = 0;
        for (const name of startup) {
          const output = bundle[name];
          if (output?.type !== "chunk") throw new Error(`Missing startup script: ${name}`);
          const bytes = Buffer.byteLength(output.code);
          total += bytes;
          if (bytes > limit) throw new Error(`Startup script exceeds ${limit} bytes: ${name} (${bytes})`);
        }
        this.info(`Dashboard startup JavaScript: ${total} bytes across ${startup.size} scripts`);
      },
    },
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle, chunk, path }) {
        // Canvas fixtures also use this Vite config. Only the dashboard starts the workbench.
        if (path !== "/index.html" || !bundle || !chunk) return;
        const entry = chunk.dynamicImports.find((file) => {
          const output = bundle[file];
          return output?.type === "chunk" && output.facadeModuleId === main;
        });
        if (!entry) throw new Error("Missing dashboard workbench import");
        const pending = new Set([entry]);
        for (const file of pending) {
          const output = bundle[file];
          if (output?.type === "chunk") {
            for (const dependency of output.imports) {
              if (dependency !== chunk.fileName && bundle[dependency]?.type === "chunk") pending.add(dependency);
            }
          }
        }
        // Grouping can create a cycle between chunks even when the source
        // graph is acyclic. Follow static imports through the startup entry
        // too, without changing which files the browser preloads or their order.
        const checked = startup;
        const visiting = new Set<string>();
        const check = (file: string) => {
          const output = bundle[file];
          if (checked.has(file) || output?.type !== "chunk") return;
          if (visiting.has(file)) {
            const chain = [...visiting, file];
            const cycle = chain.slice(chain.indexOf(file));
            throw new Error(`Circular static workbench dependency: ${cycle.join(" -> ")}`);
          }
          visiting.add(file);
          for (const dependency of output.imports) check(dependency);
          visiting.delete(file);
          checked.add(file);
        };
        check(entry);
        check(chunk.fileName);
        return [...pending]
          .map((file) => base + file)
          .filter((href) => !html.includes(`href="${href}"`))
          .map((href) => ({
            tag: "link",
            injectTo: "head" as const,
            attrs: { rel: "modulepreload", crossorigin: true, href },
          }));
      },
    },
  };
};
