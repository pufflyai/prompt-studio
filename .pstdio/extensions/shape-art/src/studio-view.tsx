import { defineView, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { Include, Panel } from "@pstdio/sdk/extensions/components";
import { settingsView } from "./settings-view";

const canvas = defineView({
  id: "studio",
  title: l10n("views.studio.title", "Shape Art"),
  body: {
    kind: "webview",
    entry: packageAsset("./view/main.tsx", import.meta.url),
    capabilities: ["commands.execute", "notification.show"],
  },
});

export const studio = defineView({
  ...canvas,
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={canvas} />
        <Panel id="settings" side="right">
          <Include view={settingsView} />
        </Panel>
      </>
    ),
  },
});
