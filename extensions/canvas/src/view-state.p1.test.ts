import { expect, test } from "bun:test";
import type { CanvasDefinition } from "./canvas-model";
import type { Camera } from "./controller/geometry";
import type { FrameTheme } from "./layout";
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
  const state = { failRead: false, failWrite: false, hold: undefined as Promise<void> | undefined };
  return {
    writes,
    state,
    preferences: {
      query: (name: string, scope: { scope: "device" }) => {
        expect(name).toBe("view:src/button.canvas.tsx");
        expect(scope).toEqual({ scope: "device" });
        return {
          getSnapshot: () => ({ data: state.failRead ? undefined : { value: stored } }),
          subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
          read: async () => {
            if (state.failRead) throw new Error("scope not supported");
            return { value: stored };
          },
        };
      },
      set: async (_name: string, value: Record<string, unknown>, scope: { scope: "device" }) => {
        expect(scope).toEqual({ scope: "device" });
        if (state.failWrite) throw new Error("preference_too_large");
        writes.push(value);
        stored = value;
        for (const listener of listeners) listener();
        await state.hold;
        return value;
      },
    },
  };
};

// A view that, like the canvas runtime, ignores incoming views while it has unsaved changes.
const openView = (device: ReturnType<typeof devicePreferences>) => {
  const shown = { camera: { x: 24, y: 64, zoom: 1 } as Camera, themes: {} as Record<string, FrameTheme> };
  const applied: DeviceView[] = [];
  let busy = false;
  let error = "";
  const view = createDeviceView({
    canvas,
    preferences: device.preferences,
    apply: (next) => {
      applied.push(next);
      if (busy) return;
      if (next.camera) shown.camera = next.camera;
      shown.themes = next.themes;
    },
    error: (message) => {
      error = message;
    },
  });
  return {
    view,
    shown,
    applied,
    busy: (value: boolean) => {
      busy = value;
    },
    pan: (camera: Camera) => {
      shown.camera = camera;
      return view.save({ camera });
    },
    theme: (id: string, theme: string) => {
      shown.themes = { ...shown.themes, [id]: theme };
      return view.save({ themes: { [id]: theme } });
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
  expect(opened.shown).toEqual({ camera: { x: 7, y: 8, zoom: 3 }, themes: { Ghost: "dracula" } });
  // Only the first read offers the camera; later changes bring themes only.
  expect(opened.applied.slice(1).every((view) => view.camera === undefined)).toBe(true);
  opened.view.dispose();
});

test("a pan before the stored view arrives keeps the pan, waits for the read, and keeps the saved themes", async () => {
  const device = devicePreferences({ camera: { x: 7, y: 8, zoom: 3 }, themes: { Ghost: "dracula" } });
  const opened = openView(device);
  void opened.pan({ x: 1, y: 2, zoom: 2 });
  expect(device.writes).toEqual([]);
  await turn();
  await turn();
  expect(device.writes.at(-1)).toEqual({ camera: { x: 1, y: 2, zoom: 2 }, themes: { Ghost: "dracula" } });
  expect(opened.shown).toEqual({ camera: { x: 1, y: 2, zoom: 2 }, themes: { Ghost: "dracula" } });
  opened.view.dispose();
});

test("when the stored view can't be read, nothing overwrites it and the problem is shown", async () => {
  const device = devicePreferences({ themes: { Ghost: "dracula" } });
  device.state.failRead = true;
  const opened = openView(device);
  await turn();
  await opened.theme("Primary", "pstdio-dark");
  await opened.pan({ x: 1, y: 2, zoom: 2 });
  expect(device.writes).toEqual([]);
  expect(opened.error()).toContain("unavailable");
  opened.view.dispose();
});

test("a theme set in another view is kept even when this view was busy and could not show it", async () => {
  const device = devicePreferences();
  const first = openView(device);
  const second = openView(device);
  await turn();
  second.busy(true);
  await first.theme("Primary", "pstdio-dark");
  expect(second.shown.themes).toEqual({});
  second.busy(false);
  await second.pan({ x: 4, y: 4, zoom: 1 });
  expect(device.writes.at(-1)).toEqual({ camera: { x: 4, y: 4, zoom: 1 }, themes: { Primary: "pstdio-dark" } });
  expect(second.shown.themes).toEqual({ Primary: "pstdio-dark" });
  first.view.dispose();
  second.view.dispose();
});

test("an earlier save's echo does not undo a later choice, and a failed save is replaced by the next one", async () => {
  const device = devicePreferences();
  const opened = openView(device);
  await turn();
  let release = () => {};
  device.state.hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = opened.theme("Primary", "pstdio-dark");
  const second = opened.theme("Ghost", "dracula");
  release();
  await Promise.all([first, second]);
  device.state.hold = undefined;
  expect(device.writes.at(-1)).toEqual({
    camera: { x: 24, y: 64, zoom: 1 },
    themes: { Primary: "pstdio-dark", Ghost: "dracula" },
  });
  device.state.failWrite = true;
  await opened.pan({ x: 9, y: 9, zoom: 1 });
  expect(opened.error()).toContain("preference_too_large");
  device.state.failWrite = false;
  await opened.pan({ x: 10, y: 10, zoom: 1 });
  expect(opened.error()).toBe("");
  expect(device.writes.at(-1)).toEqual({
    camera: { x: 10, y: 10, zoom: 1 },
    themes: { Primary: "pstdio-dark", Ghost: "dracula" },
  });
  opened.view.dispose();
});

test("a save keeps the themes of frames missing from this build, up to a limit", async () => {
  const missing = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`Old${index}`, "dracula"]));
  const device = devicePreferences({ themes: { ...missing, Ghost: "dracula" } });
  const opened = openView(device);
  await turn();
  expect(opened.shown.themes).toEqual({ Ghost: "dracula" });
  await opened.theme("Primary", "pstdio-dark");
  const themes = (device.writes.at(-1) as { themes: Record<string, string> }).themes;
  expect(themes).toMatchObject({ Ghost: "dracula", Primary: "pstdio-dark", Old59: "dracula", Old10: "dracula" });
  expect(Object.keys(themes)).toHaveLength(52);
  expect(themes.Old9).toBeUndefined();
  opened.view.dispose();
});

test("changing a theme while following keeps the local camera preference", async () => {
  const camera = { x: 7, y: 8, zoom: 2 };
  const device = devicePreferences({ camera });
  const opened = openView(device);
  await turn();
  opened.shown.camera = { x: 90, y: 95, zoom: 3 };
  await opened.theme("Primary", "dracula");
  expect(device.writes.at(-1)).toMatchObject({ camera });
  opened.view.dispose();
});
