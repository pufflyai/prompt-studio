import { expect, test } from "bun:test";
import { modePanelFixture, pageRef } from "./mode-panel-state.fixture";

const fixture = () => {
  const s = modePanelFixture(undefined, true, [
    {
      id: "document-collection",
      ref: pageRef("document-collection"),
      path: "document-collection",
      modeId: "alpha",
      parentId: "alpha",
      resource: { kinds: [{ kind: "resource-kind", id: "document" }] },
      document: { metadataKey: "file" },
      view: { kind: "view", id: "document" },
    },
  ]);
  const navigateDocument = (file: string) =>
    s.w.pageLocations.navigate({
      kind: "page",
      page: pageRef("document-collection"),
      resource: { type: "document", id: "one", metadata: { file } },
    });
  return { ...s, navigateDocument };
};

test("a primary document moved to Side keeps its content while another document opens in Main", () => {
  const s = fixture();
  s.navigateDocument("a");
  s.w.movePanel(s.w.pages.getContent()!.widgetId, "side");
  s.navigateDocument("b");
  expect(s.w.layout.listPanelInstances("side").map((tab) => tab.resource?.metadata?.file)).toEqual(["a"]);
  expect(s.w.pages.getContent()?.resource?.metadata?.file).toBe("b");
});
