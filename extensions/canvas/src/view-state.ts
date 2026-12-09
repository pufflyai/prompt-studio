import type { CanvasDefinition } from "./canvas-model";
import type { Camera } from "./controller/geometry";
import { type FrameTheme, type Layout, object, readLayout } from "./layout";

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

/**
 * Keeps one canvas's camera and frame themes in a device preference. Every save writes the whole current view,
 * so a failed or overlapping write never merges into stale state, and a failure never touches shared positions.
 */
export const createDeviceView = (input: {
  canvas: CanvasDefinition;
  preferences: Preferences;
  current: () => Pick<Layout, "camera" | "themes">;
  apply: (view: DeviceView) => void;
  error: (message: string) => void;
}) => {
  const { canvas, preferences } = input;
  const name = deviceViewName(canvas);
  const query = preferences.query(name, scope);
  let active = true;
  let writes = Promise.resolve();
  let latest = 0;
  // Another view of this canvas on this device may change it; the host notifies every observer.
  const applySnapshot = () => {
    const data = query.getSnapshot().data;
    if (active && data) input.apply(readDeviceView(data.value, canvas.items));
  };
  const unsubscribe = query.subscribe(applySnapshot);
  query.read().then(applySnapshot, (reason) => {
    if (active) input.error(`View settings for this device are unavailable: ${String(reason)}`);
  });
  return {
    save() {
      const { camera, themes } = input.current();
      const value: Record<string, unknown> = structuredClone({ ...readDeviceView({ camera, themes }, canvas.items) });
      const own = ++latest;
      writes = writes.then(async () => {
        try {
          await preferences.set(name, value, scope);
          if (active && own === latest) input.error("");
        } catch (reason) {
          if (active && own === latest)
            input.error(`View settings could not be saved on this device: ${String(reason)}`);
        }
      });
      return writes;
    },
    dispose() {
      active = false;
      unsubscribe();
    },
  };
};
