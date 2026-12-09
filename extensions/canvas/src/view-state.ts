import type { CanvasDefinition } from "./canvas-model";
import type { Camera } from "./controller/geometry";
import { type FrameTheme, type LayoutChange, object, readLayout } from "./layout";

type DeviceScope = { scope: "device" };
interface PreferenceQuery {
  getSnapshot(): { data?: { value?: unknown } };
  subscribe(listener: () => void): () => void;
  read(): Promise<unknown>;
}
// The parts of the webview client's `preferences` this canvas uses.
interface Preferences {
  query(name: string, scope: DeviceScope): PreferenceQuery;
  set(name: string, value: Record<string, unknown>, scope: DeviceScope): Promise<unknown>;
}
export interface DeviceView {
  camera?: Camera;
  themes: Record<string, FrameTheme>;
}

// Camera and frame themes are how this device looks at a canvas. They never leave the device.
const scope: DeviceScope = { scope: "device" };
export const deviceViewName = (canvas: CanvasDefinition) => `view:${canvas.id}`;
// Only frames the canvas still has keep a theme, so removed frames never fill the preference.
export const readDeviceView = (value: unknown, items: CanvasDefinition["items"]): DeviceView => {
  const saved = object(value);
  const layout = readLayout({ version: 1, camera: saved.camera, themes: saved.themes }, items);
  return { ...(saved.camera ? { camera: layout.camera } : {}), themes: layout.themes };
};
export const sameThemes = (a: Record<string, FrameTheme>, b: Record<string, FrameTheme>) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

/**
 * Keeps one canvas's camera and frame themes in a device preference, apart from the shared frame positions.
 *
 * - Nothing is saved until the stored view has been read, so an early pan can't replace saved themes with defaults.
 * - Saved themes start from the latest stored value plus this view's own unconfirmed changes, not from what the
 *   canvas shows, so a change from another view that the canvas could not show yet is kept.
 * - The stored camera is offered once, on the first read; later changes only bring themes.
 */
export const createDeviceView = (input: {
  canvas: CanvasDefinition;
  preferences: Preferences;
  camera: () => Camera;
  apply: (view: DeviceView) => void;
  error: (message: string) => void;
}) => {
  const { canvas, preferences } = input;
  const name = deviceViewName(canvas);
  const query = preferences.query(name, scope);
  let active = true;
  let loaded = false;
  let queued = false;
  let stored: Record<string, FrameTheme> = {};
  // Theme choices of this view that the stored value may not show yet.
  let own: Record<string, FrameTheme> = {};
  let inflight = 0;
  let writes = Promise.resolve();
  let latest = 0;
  const themes = () => ({ ...stored, ...own });
  const write = () => {
    const value = { camera: { ...input.camera() }, themes: themes() };
    const mine = ++latest;
    inflight++;
    writes = writes.then(async () => {
      try {
        await preferences.set(name, value, scope);
        if (active && mine === latest) input.error("");
      } catch (reason) {
        if (active && mine === latest)
          input.error(`View settings could not be saved on this device: ${String(reason)}`);
      } finally {
        inflight--;
      }
    });
    return writes;
  };
  const applySnapshot = () => {
    const data = query.getSnapshot().data;
    if (!active || !data) return;
    const view = readDeviceView(data.value, canvas.items);
    stored = view.themes;
    // Once every write of this view has been stored, the stored value is the whole truth.
    if (!inflight && !queued) own = {};
    input.apply({ ...(!loaded && view.camera ? { camera: view.camera } : {}), themes: themes() });
    if (loaded) return;
    loaded = true;
    if (queued) {
      queued = false;
      void write();
    }
  };
  const unsubscribe = query.subscribe(applySnapshot);
  query.read().then(applySnapshot, (reason) => {
    if (active) input.error(`View settings for this device are unavailable: ${String(reason)}`);
  });
  return {
    save(change: Pick<LayoutChange, "camera" | "themes">) {
      own = readDeviceView({ themes: { ...own, ...change.themes } }, canvas.items).themes;
      if (!loaded) {
        queued = true;
        return writes;
      }
      return write();
    },
    dispose() {
      active = false;
      unsubscribe();
    },
  };
};
