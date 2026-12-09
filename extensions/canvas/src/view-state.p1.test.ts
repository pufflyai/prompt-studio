import { expect, test } from "bun:test";
import type { CanvasDefinition } from "./canvas-model";
import type { Layout } from "./layout";
import { createDeviceView, type DeviceView } from "./view-state";

const canvas: CanvasDefinition = {
  id: "src/button.canvas.tsx",
  name: "Button",
  group: "",
  items: ["Primary", "Ghost"].map((id, index) => ({
    id,
    name: id,
    position: { x: index * 100, y: 0 },
    width: 10,
    height: 10,
    preview: { source: "button.canvas.tsx", exportName: id, viewportHeight: 10, revision: "one" },
  })),
};
const turn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// One device's preference store, shared by every view of the canvas on that device.
const devicePreferences = (initial?: unknown) => {
  let stored = initial;
  const listeners = new Set<() => void>();
  const writes: unknown[] = [];
  let failing = false;
  return {
    writes,
    fail: (value: boolean) => {
      failing = value;
    },
    preferences: {
      query: (name: string, scope: { scope: "device" }) => {
        expect(name).toBe("view:src/button.canvas.tsx");
        expect(scope).toEqual({ scope: "device" });
        return {
          getSnapshot: () => ({ data: { value: stored } }),
          subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
          read: async () => ({ value: stored }),
        };
      },
      set: async (_name: string, value: Record<string, unknown>) => {
        if (failing) throw new Error("preference_too_large");
        writes.push(value);
        stored = value;
        for (const listener of listeners) listener();
        return value;
      },
    },
  };
};

const openView = (device: ReturnType<typeof devicePreferences>) => {
  let state: Pick<Layout, "camera" | "themes"> = { camera: { x: 24, y: 24, zoom: 1 }, themes: {} };
  const applied: DeviceView[] = [];
  let error = "";
  const view = createDeviceView({
    canvas,
    preferences: device.preferences,
    current: () => state,
    apply: (next) => {
      applied.push(next);
      state = { camera: next.camera ?? state.camera, themes: next.themes };
    },
    error: (message) => {
      error = message;
    },
  });
  return {
    view,
    applied,
    set: (next: Partial<Pick<Layout, "camera" | "themes">>) => {
      state = { ...state, ...next };
    },
    error: () => error,
  };
};

test("a canvas opens with this device's camera and the themes of frames it still has", async () => {
  const device = devicePreferences({
    camera: { x: 7, y: 8, zoom: 3 },
    themes: { Ghost: "dracula", Removed: "dracula", Primary: 42 },
  });
  const opened = openView(device);
  await turn();
  expect(opened.applied.at(-1)).toEqual({ camera: { x: 7, y: 8, zoom: 3 }, themes: { Ghost: "dracula" } });
  opened.view.dispose();
});

test("every save writes the whole current view, and a failed save is reported and replaced by the next one", async () => {
  const device = devicePreferences();
  const opened = openView(device);
  await turn();
  device.fail(true);
  opened.set({ themes: { Primary: "pstdio-dark" } });
  await opened.view.save();
  expect(opened.error()).toContain("preference_too_large");
  device.fail(false);
  opened.set({ camera: { x: 5, y: 6, zoom: 2 } });
  // Two overlapping saves: the stored value is the latest whole view, not a merge of older ones.
  const first = opened.view.save();
  opened.set({ themes: { Primary: "pstdio-dark", Ghost: "dracula" } });
  await Promise.all([first, opened.view.save()]);
  expect(opened.error()).toBe("");
  expect(device.writes.at(-1)).toEqual({
    camera: { x: 5, y: 6, zoom: 2 },
    themes: { Primary: "pstdio-dark", Ghost: "dracula" },
  });
  opened.view.dispose();
});

test("a theme set in another view of the same canvas on this device reaches this view", async () => {
  const device = devicePreferences();
  const first = openView(device);
  const second = openView(device);
  await turn();
  first.set({ themes: { Primary: "pstdio-dark" } });
  await first.view.save();
  expect(second.applied.at(-1)?.themes).toEqual({ Primary: "pstdio-dark" });
  second.set({ camera: { x: 4, y: 4, zoom: 1 } });
  await second.view.save();
  expect(device.writes.at(-1)).toEqual({ camera: { x: 4, y: 4, zoom: 1 }, themes: { Primary: "pstdio-dark" } });
  first.view.dispose();
  second.view.dispose();
});
