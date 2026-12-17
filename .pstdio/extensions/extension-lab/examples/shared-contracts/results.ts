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
        const lines = await Promise.all(
          providers.map(async (provider) => {
            const names = await client.contracts.execute(provider, { query: "Release" });
            return `${provider.title} — ${names.join(", ")}`;
          }),
        );
        if (revision === current) mount.innerText = lines.join("\n") || "No sources enabled";
      } catch (error) {
        if (revision === current) mount.innerText = String(error);
      }
    }
    const stop = client.events.subscribe(viewDataEvents.extensionsChanged, refresh);
    void refresh();
    return () => {
      revision++;
      stop();
    };
  },
});
