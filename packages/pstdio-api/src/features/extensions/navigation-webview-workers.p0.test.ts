import { expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "pstdio-api-contracts";
import { navigationWebviewOwners } from "./navigation-webview-workers";

test("only navigation-reachable webviews contribute backend prewarm owners", () => {
  const ref = (id: string, kind: string) => ({ extensionId: "example.tool", id, kind });
  const metadata = {
    navigationItems: [
      {
        action: {
          kind: "compound",
          targets: [
            { kind: "page", page: ref("home", "page") },
            { kind: "panel", panel: ref("visible", "view") },
          ],
        },
      },
    ],
    pages: [{ id: "example.tool.page.home", main: { kind: "view", view: ref("visible", "view") } }],
    views: [
      { id: "example.tool.view.visible", extensionId: "example.tool", body: { kind: "webview" } },
      { id: "other.tool.view.hidden", extensionId: "other.tool", body: { kind: "webview" } },
    ],
  } as unknown as WorkbenchExtensionMetadata;
  expect([...navigationWebviewOwners(metadata)]).toEqual(["example.tool"]);
});
