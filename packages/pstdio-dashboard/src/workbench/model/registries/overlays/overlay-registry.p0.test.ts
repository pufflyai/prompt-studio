import { expect, test } from "bun:test";
import { createWorkbench } from "@/workbench/public/index";

// Critical: authority can retain an empty shell without treating a missing viewer as presented.
test("an overlay opening retains its identity through layout rotation and expires on replacement or close", async () => {
  const workbench = createWorkbench();
  workbench.views.registerView({ id: "example", title: "Example", body: { kind: "react", render: () => null } });
  workbench.overlays.registerOverlay({ id: "example", viewId: "example" });
  try {
    const id = workbench.overlays.openOverlay("example");
    const presented = workbench.overlays.captureInvocation(id);
    const opening = workbench.overlays.captureInvocation(id, { requirePlacement: false });
    workbench.layout.setPersistenceScope("another-mode");
    expect(presented?.()).toBe(false);
    expect(opening?.()).toBe(true);
    const next = workbench.overlays.openOverlay("example");
    expect(next).toBe(id);
    expect(opening?.()).toBe(false);
    const current = workbench.overlays.captureInvocation(next, { requirePlacement: false });
    workbench.overlays.closeOverlay(next);
    expect(current?.()).toBe(false);
  } finally {
    await workbench.dispose();
  }
});
