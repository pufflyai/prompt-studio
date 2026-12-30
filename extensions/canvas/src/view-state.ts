import type { CanvasDefinition } from "./canvas-model";
import type { Camera } from "./controller/geometry";
import { type FrameTheme, isFrameTheme, type LayoutChange, object, readLayout } from "./layout";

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

// Saved camera and themes are device preferences. Only an explicit presentation shares the current visible area.
const scope: DeviceScope = { scope: "device" };
export const deviceViewName = (canvas: CanvasDefinition) => `view:${canvas.id}`;
// Themes of frames missing from the current build are kept, so a frame that is briefly gone keeps its theme.
// Only the newest few are kept, so removed frames can't fill the preference.
const keptMissingThemes = 50;
const readThemes = (value: unknown) =>
  Object.fromEntries(Object.entries(object(value)).filter(([, theme]) => isFrameTheme(theme))) as Record<
    string,
    FrameTheme
  >;
// The view to show: only frames the canvas has get a theme.
export const readDeviceView = (value: unknown, items: CanvasDefinition["items"]): DeviceView => {
  const saved = object(value);
  const layout = readLayout({ version: 1, camera: saved.camera, themes: saved.themes }, items);
  return { ...(saved.camera ? { camera: layout.camera } : {}), themes: layout.themes };
};

/**
 * Keeps one canvas's camera and frame themes in a device preference, apart from the shared frame positions.
 *
 * - Nothing is saved until the stored view has been read, so an early pan can't replace saved themes with defaults.
 * - Saved themes start from the latest stored value plus this view's own unconfirmed changes, not from what the
 *   canvas shows, so a change from another view that the canvas could not show yet is kept.
 * - The stored camera is offered once, on the first read, unless the person already moved the camera; later
 *   changes only bring themes.
 */
export const createDeviceView = (input: {
  canvas: CanvasDefinition;
  preferences: Preferences;
  apply: (view: DeviceView) => void;
  error: (message: string) => void;
}) => {
  const { canvas, preferences } = input;
  const name = deviceViewName(canvas);
  const query = preferences.query(name, scope);
  let active = true;
  let loaded = false;
  let queued = false;
  let panned = false;
  let preferenceCamera = readLayout(null, canvas.items).camera;
  let stored: Record<string, FrameTheme> = {};
  // Theme choices of this view that the stored value may not show yet.
  let own: Record<string, FrameTheme> = {};
  let inflight = 0;
  let writes = Promise.resolve();
  let latest = 0;
  const known = new Set(canvas.items.map((item) => item.id));
  const themes = () => {
    const all = { ...stored, ...own };
    const missing = Object.keys(all).filter((id) => !known.has(id));
    for (const id of missing.slice(0, -keptMissingThemes)) delete all[id];
    return all;
  };
  const visible = () => Object.fromEntries(Object.entries(themes()).filter(([id]) => known.has(id)));
  const write = () => {
    const value = { camera: { ...preferenceCamera }, themes: themes() };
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
    if (!loaded && !panned) preferenceCamera = view.camera ?? preferenceCamera;
    stored = readThemes(object(data.value).themes);
    // Once every write of this view has been stored, the stored value is the whole truth.
    if (!inflight && !queued) own = {};
    input.apply({ ...(!loaded && !panned && view.camera ? { camera: view.camera } : {}), themes: visible() });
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
      own = readThemes({ ...own, ...change.themes });
      if (change.camera) {
        panned = true;
        preferenceCamera = change.camera;
      }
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
