# Discover two data sources

This standalone example needs a host and SDK supporting extension API 0.6.7.
Use a fresh extension with the three files below. The two commands share one
package for convenience. Move either to another enabled extension with the
same contract file to try cross-extension lookup.

## contract.ts

```ts
import { contractRef, params } from "@pstdio/sdk/extensions";

export const schema = { query: params.text({ required: true }) };
export const search = contractRef.forExtension({ publisher: "example", name: "dashboard" })<
  { query: string }, string[]
>("data-source.query", { schema });
```

## extension.ts

```ts
import { commandsDiscover, defineCommand, defineExtension, defineView, packageAsset } from "@pstdio/sdk/extensions";
import { schema, search } from "./contract";

const source = (id: string, title: string, items: string[]) => defineCommand({
  id, title, params: schema, implements: [search],
  run: (_, { query }) => items.filter(item => item.includes(query)),
});

export default defineExtension({
  commands: [source("mail", "Mail", ["Release notes", "Travel"]), source("issues", "Issues", ["Release checklist"])],
  views: [defineView({
    id: "results", title: "Release search",
    body: {
      kind: "webview", entry: packageAsset("./results.ts", import.meta.url),
      capabilities: [commandsDiscover(search), "commands.execute"],
    },
  })],
});
```

## results.ts

```ts
import { createWebviewClient, defineExtensionView, viewDataEvents } from "@pstdio/sdk/extensions";
import { search } from "./contract";

export default defineExtensionView({
  render({ host, mount }) {
    const client = createWebviewClient(host);
    let revision = 0;
    async function refresh() {
      const current = ++revision;
      try {
        const providers = await client.contracts.discover(search);
        const lines = await Promise.all(providers.map(async provider => {
          const names = await client.contracts.execute(provider, { query: "Release" });
          return provider.title + " — " + names.join(", ");
        }));
        if (revision === current) mount.innerText = lines.join("\n") || "No sources enabled";
      } catch (error) {
        if (revision === current) mount.innerText = String(error);
      }
    }
    const stop = client.events.subscribe(viewDataEvents.extensionsChanged, refresh);
    void refresh();
    return () => { revision++; stop(); };
  },
});
```

Open the results view in a page. Mail returns “Release notes” and Issues returns
“Release checklist”. Disable a separately installed provider and its line disappears.
