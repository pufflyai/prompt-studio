import { expect, test } from "bun:test";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerPanel,
  viewerResource,
} from "../controllers/resource-viewers/resource-viewer-test-fixture";
import { retainPlacementTextOnRemoval } from "./placement-text-removal";

test("resource removal retains a live editor after it moves from Side to Main", async () => {
  const { w, openSide, openMain, side } = createResourceViewerFixture();
  await openSide("record");
  const source = side();
  const invocation = w.viewers.capturePlacementContext(source);
  const finishClose = Promise.withResolvers<void>();
  const unsubscribe = retainPlacementTextOnRemoval({
    workbench: w,
    placement: source,
    invocation,
    projectId: "project",
    current: () => invocation.isViewerCurrent?.() === true,
    close: () => finishClose.promise,
  });
  try {
    await openMain("record");
    const destination = w.pages.getContent()?.placementIdentity;
    expect(destination).toBeDefined();
    expect(destination).not.toEqual(source.placementIdentity);
    expect(invocation.isViewerCurrent?.()).toBe(true);

    w.resources.removed(viewerResource("record"));

    expect(w.pages.getContent()?.placementIdentity).toEqual(destination);
    expect(w.getPrimaryResource()?.id).toBe("record");
  } finally {
    unsubscribe();
    finishClose.resolve();
    await w.dispose();
  }
});

test.each([false, true])("resource removal retains a reopened Side editor when Main leaves=%s", async (leaveMain) => {
  const { w, openMain, side } = createResourceViewerFixture({ homePage: true, viewerCardinality: "one" });
  const openSide = (id: string) =>
    w.navigation.openPanel({ panel: viewerPanel, resource: viewerResource(id), region: "side" });
  await openSide("first");
  const original = side();
  const finishClose = Promise.withResolvers<void>();
  const retain = (placement: typeof original) => {
    const invocation = w.viewers.capturePlacementContext(placement);
    return retainPlacementTextOnRemoval({
      workbench: w,
      placement,
      invocation,
      projectId: "project",
      current: () => invocation.isViewerCurrent?.() === true,
      close: () => finishClose.promise,
    });
  };
  const unsubscribeOriginal = retain(original);
  await openMain("first");
  await openSide("second");
  const reopened = side();
  expect(reopened.placementIdentity).toEqual(original.placementIdentity);
  const unsubscribeReopened = retain(reopened);
  try {
    if (leaveMain) await w.navigation.openPage({ page: viewerPage("home") });
    w.resources.removed(viewerResource("second"));

    expect(side()?.resource?.id).toBe("second");
    if (!leaveMain) {
      w.resources.removed(viewerResource("first"));
      expect(w.pages.getContent()?.resource?.id).toBe("first");
    }
  } finally {
    unsubscribeReopened();
    unsubscribeOriginal();
    finishClose.resolve();
    await w.dispose();
  }
});
