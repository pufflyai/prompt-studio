import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { normalizePath, type Plugin, parseSync } from "vite";

const registry = "\0workbench-icon-registry";
type Lucide = typeof import("lucide-react");

// Keep UI's named imports inline, including the icon picker. The same
// component must be returned for lookup by its public string name.
const inlineIcons = (directory: string, lucide: Lucide) => {
  const used = new Set<unknown>();
  for (const filename of readdirSync(directory)) {
    if (!filename.endsWith(".js")) continue;
    const source = readFileSync(path.join(directory, filename), "utf8");
    if (!source.includes("lucide-react")) continue;
    for (const node of parseSync(filename, source).program.body) {
      if (node.type !== "ImportDeclaration" || node.source.value !== "lucide-react") continue;
      for (const binding of node.specifiers) {
        if (binding.type === "ImportSpecifier" && binding.imported.type === "Identifier") {
          used.add(lucide[binding.imported.name as keyof Lucide]);
        }
      }
    }
  }
  return used;
};

const registrySource = (directory: string, entry: string, helper: string, emit: (source: string) => string) => {
  const fromUi = createRequire(path.join(directory, "index.js"));
  const lucide = fromUi("lucide-react") as Lucide;
  const license = readFileSync(fromUi.resolve("lucide-react/LICENSE"), "utf8")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;");
  const used = inlineIcons(directory, lucide);
  const direct: string[] = [];
  const groups: string[] = [];
  const names: string[] = [];
  const glyphs: string[] = [];
  // Chunk by name so displaying one unusual icon never fetches the whole library.
  const flush = () => {
    if (!glyphs.length) return;
    const source = `<svg xmlns="http://www.w3.org/2000/svg"><metadata>${license}</metadata>${glyphs.join("")}</svg>`;
    groups.push(`[import.meta.ROLLUP_FILE_URL_${emit(source)},${JSON.stringify(names.join(" "))}]`);
    names.length = 0;
    glyphs.length = 0;
  };
  for (const [name, component] of Object.entries(lucide.icons)) {
    if (used.has(component)) {
      direct.push(name);
      continue;
    }
    const markup = renderToStaticMarkup(createElement(component));
    const match = markup.match(/^<svg [^>]*class="[^"]* lucide-([a-z0-9-]+)"[^>]*>(.*)<\/svg>$/);
    const canonical = match?.[1].replace(/(?:^|-)([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
    if (!match || canonical !== name) throw new Error(`Cannot encode Lucide icon ${name}`);
    names.push(match[1]);
    glyphs.push(`<g id="${name}">${match[2]}</g>`);
    if (glyphs.length === 32) flush();
  }
  flush();
  const original = JSON.stringify(entry);
  return `
    export * from ${original};
    import {createLucideIcon,${direct.join(",")}} from ${original};
    import {createIconRegistry} from ${JSON.stringify(helper)};
    export const icons=createIconRegistry({${direct.join(",")}},createLucideIcon,[${groups.join(",")}]);
  `;
};

// Only the packaged dashboard controls its asset origin. Keep the published UI
// library, dev server and workspace relay on the standard Lucide components.
export const createIconSprites = (): Plugin => {
  let directory: string;
  let entry: string;
  let helper: string;
  return {
    name: "workbench-icon-sprites",
    apply: "build",
    enforce: "pre",
    configResolved(config) {
      helper = normalizePath(path.resolve(config.root, "src/lib/icon-sprite-registry.ts"));
    },
    async buildStart() {
      const ui = await this.resolve("@pstdio/ui");
      if (!ui) throw new Error("Cannot resolve UI for icon registry");
      directory = normalizePath(path.dirname(ui.id));
      const lucide = await this.resolve("lucide-react", ui.id, { skipSelf: true });
      if (!lucide) throw new Error("Cannot resolve UI icon package");
      entry = lucide.id;
    },
    resolveId(source, importer) {
      if (source === "lucide-react" && importer?.startsWith(`${directory}/`)) return registry;
    },
    load(id) {
      if (id !== registry) return;
      return registrySource(directory, entry, helper, (source) =>
        this.emitFile({ type: "asset", name: "icons.svg", source }),
      );
    },
  };
};
