import { describe, expect, test } from "bun:test";
import { createContextKeyService } from "../../shared/context/context-key-service";
import { batchWorkbenchChanges } from "../../shared/store/workbench-batch";
import { createWorkbenchFocusController } from "./focus-controller";

describe("createWorkbenchFocusController", () => {
  test("focus listeners observe the matching context when focus changes and clears", () => {
    const context = createContextKeyService();
    const focus = createWorkbenchFocusController({ context });
    const observed: unknown[] = [];
    const subscription = focus.onDidChange((region) => observed.push({ region, context: { ...context.snapshot() } }));
    try {
      focus.setActiveRegion("main");
      focus.clearFocus();
      expect(observed).toMatchObject([
        { region: "main", context: { workbenchFocus: true, mainFocus: true, activeWorkbenchFocusRegion: "main" } },
        { region: undefined, context: { workbenchFocus: false, mainFocus: false } },
      ]);
    } finally {
      subscription.dispose();
    }
  });

  test("focus listeners observe only the final region of a navigation batch", () => {
    const context = createContextKeyService();
    const focus = createWorkbenchFocusController({ context });
    focus.setActiveRegion("side");
    const observed: unknown[] = [];
    const subscription = focus.onDidChange((region) => observed.push(region));
    try {
      batchWorkbenchChanges(() => {
        focus.setActiveRegion("main");
        focus.setActiveRegion("side");
      });
      expect(observed).toEqual([]);
      batchWorkbenchChanges(() => {
        focus.setActiveRegion("secondary");
        focus.setActiveRegion("main");
      });
      expect(observed).toEqual(["main"]);
    } finally {
      subscription.dispose();
    }
  });

  test("derives workbench focus context keys from the active region", () => {
    const context = createContextKeyService();
    const focus = createWorkbenchFocusController({ context });

    focus.setActiveRegion("sidenav");

    expect(context.snapshot()).toMatchObject({
      workbenchFocus: true,
      activeWorkbenchFocusRegion: "sidenav",
      sidenavFocus: true,
      mainFocus: false,
      secondaryFocus: false,
      sideFocus: false,
    });

    focus.setActiveRegion("main");

    expect(context.snapshot()).toMatchObject({
      workbenchFocus: true,
      activeWorkbenchFocusRegion: "main",
      sidenavFocus: false,
      mainFocus: true,
      secondaryFocus: false,
      sideFocus: false,
    });

    focus.clearFocus();

    expect(context.snapshot()).toMatchObject({
      workbenchFocus: false,
      sidenavFocus: false,
      mainFocus: false,
      secondaryFocus: false,
      sideFocus: false,
    });
  });

  test("tracks Secondary and Side Panel focus as distinct logical roles", () => {
    const context = createContextKeyService();
    const focus = createWorkbenchFocusController({ context });

    focus.setActiveRegion("secondary");
    expect(context.snapshot()).toMatchObject({
      activeWorkbenchFocusRegion: "secondary",
      secondaryFocus: true,
      sideFocus: false,
    });

    focus.setActiveRegion("side");
    expect(context.snapshot()).toMatchObject({
      activeWorkbenchFocusRegion: "side",
      secondaryFocus: false,
      sideFocus: true,
    });
  });
});
