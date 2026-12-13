import { expect, test } from "bun:test";
import {
  createResourceViewerFixture,
  viewerResource,
} from "../controllers/resource-viewers/resource-viewer-test-fixture";
import { retainPlacementTextOnRemoval } from "./placement-text-removal";

test("resource removal retains a live editor after it moves from Side to Main", async () => {
  const { w, openSide, openMain, side } = createResourceViewerFixture();
  await openSide("record");
  const source = side();
  const invocation = w.viewers.captureContext(source.placementIdentity);
  const finishClose = Promise.withResolvers<void>();
  const unsubscribe = retainPlacementTextOnRemoval({
    workbench: w,
    placement: source,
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
