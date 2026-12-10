import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { preparePackagedExtensionSource } from "../packaged/packaged-extension-source";

/** Fixed PS-1478 diagnostic: 24 rows and 5000 rows; the large graph contains 200 modules / 5.4 MB. */
export const prepareOpeningFixture = async (root: string) => {
  const source = join(root, "fixture-source");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "opening-fixture",
      publisher: "pstdio",
      version: "1.0.0",
      displayName: "Opening fixture",
      main: "./extension.ts",
      type: "module",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      dependencies: {
        "@pstdio/sdk": "workspace:*",
        "@pstdio/ui": "workspace:*",
        "@chakra-ui/react": "3.32.0",
        "@emotion/react": "11.14.0",
        "@tanstack/react-query": "5.90.21",
        react: "19.2.4",
        "react-dom": "19.2.4",
      },
    }),
  );
  const imports: string[] = [];
  for (let index = 0; index < 200; index++) {
    // Distinct deterministic literals stay in the module graph without a generated tracked blob.
    const text = Array.from({ length: 27000 }, (_, offset) =>
      String.fromCharCode(32 + ((offset * 31 + index * 17) % 90)),
    ).join("");
    writeFileSync(join(source, `payload-${index}.ts`), `export default ${JSON.stringify(text)};`);
    imports.push(`import p${index} from './payload-${index}';`);
  }
  writeFileSync(
    join(source, "large-payload.ts"),
    `${imports.join("\n")}\nexport const payload = [${Array.from({ length: 200 }, (_, index) => `p${index}`).join(",")}];`,
  );
  // The pure query declares read-only execution so the host may retain its accepted display seed.
  writeFileSync(
    join(source, "extension.ts"),
    `import { defineExtension, defineCommand, defineView, definePage, defineNavigationItem, packageAsset, workbenchModes } from '@pstdio/sdk/extensions';
const read = defineCommand({ id: 'read', title: 'Read opening fixture', readOnly: true, run: () => ({ at: Date.now(), rows: Array.from({ length: 5000 }, (_, index) => ({ id: String(index), label: 'Useful row ' + index })) }) });
const views = ['typical', 'large'].map(id => defineView({ id, title: id, body: { kind: 'webview', entry: packageAsset('./' + id + '.tsx', import.meta.url), capabilities: ['commands.query'] } }));
const pages = views.map(view => definePage({ id: view.id, title: view.id, path: view.id, mode: workbenchModes.project, main: { kind: 'view', view: view.ref, cardinality: 'one' }, slots: [] }));
export default defineExtension({ commands: [read], views, pages, navigationItems: pages.map(page => defineNavigationItem({ id: page.id, label: 'Opening ' + page.id, icon: 'house', owner: workbenchModes.project, action: { kind: 'page', page: page.ref } })) });`,
  );
  // Named imports preserve tree shaking; only VirtualList needs a baseline-compatible namespace lookup.
  for (const kind of ["typical", "large"]) {
    writeFileSync(
      join(source, `${kind}.tsx`),
      `import '@pstdio/ui/style.css';
import { createWebviewClient, defineExtensionView } from '@pstdio/sdk/extensions';
import { useWebviewCommandQuery } from '@pstdio/sdk/extensions/react';
import { ChakraProvider, psTheme, ScrollArea } from '@pstdio/ui'; import * as Ui from '@pstdio/ui'; const VirtualList = Ui.VirtualList ?? (({items, children}) => <>{items.map(children)}</>);
import { useEffect, useRef, useState } from 'react'; import { createRoot } from 'react-dom/client';
${kind === "large" ? "import { payload } from './large-payload';" : "const payload = [];"}
const moduleAt = performance.timeOrigin + performance.now();
function App({host}) { const [componentAt] = useState(() => performance.timeOrigin + performance.now()); const [client] = useState(() => createWebviewClient(host)); const query = client.commands.read.query(); const value = useWebviewCommandQuery(query); const scroll = useRef(null); useEffect(() => { if (!value.data) return; requestAnimationFrame(() => requestAnimationFrame(() => parent.postMessage({ openingPaint: '${kind}', visible: document.visibilityState === 'visible', documentAt: performance.timeOrigin, moduleAt, componentAt, resources: performance.getEntriesByType('resource').filter(entry => entry.name.startsWith('http')).sort((a,b) => b.duration-a.duration).slice(0,20).map(entry => ({file: new URL(entry.name).pathname.split('/').pop(), start: performance.timeOrigin+entry.startTime, duration: entry.duration})), fresh: !value.fetching, dataAt: value.data.at, at: performance.timeOrigin + performance.now() }, '*'))); }, [value.data, value.fetching]); if (!value.data) return <p>Loading fixture</p>; const rows = value.data.rows.slice(0, ${kind === "large" ? 5000 : 24}); return <ChakraProvider value={psTheme}><div data-opening-useful='${kind}' data-opening-fresh={value.data.at} data-payload-bytes={payload.reduce((sum, item) => sum + item.length, 0)} style={{height:'100%'}}><p>Useful ${kind} content</p><ScrollArea height='full' viewportRef={scroll}><VirtualList items={rows} itemKey={row => row.id} scrollRef={scroll} estimateSize={32}>{row => <div style={{height:32}}>{row.label}</div>}</VirtualList></ScrollArea></div></ChakraProvider>; }
export default defineExtensionView({ render: ({host, mount}) => { const root = createRoot(mount); root.render(<App host={host}/>); return () => root.unmount(); } });`,
    );
  }
  return preparePackagedExtensionSource(join(root, "installed"), source, { install: true });
};
