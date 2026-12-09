import type { CanvasDefinition } from "./canvas-model";
import type { Camera } from "./controller/geometry";
import { type FrameTheme, isFrameTheme, type Layout, type LayoutChange, object, readLayout } from "./layout";

type DeviceScope = { scope: "device" };
// The parts of the webview client's `preferences` this canvas uses.
interface Preferences {
  get(name: string, scope: DeviceScope): Promise<unknown>;
  set(name: string, value: Record<string, unknown>, scope: DeviceScope): Promise<unknown>;
}
interface ViewState {
  camera?: Camera;
  themes: Record<string, FrameTheme>;
}

// Camera and frame themes are how this device looks at a canvas. They never leave the device.
const scope: DeviceScope = { scope: "device" };
const preferenceName = (canvas: CanvasDefinition) => `view:${canvas.id}`;
const readViewState = (value: unknown): ViewState => {
  const saved = object(value);
  const themes = object(saved.themes);
  return {
    ...(saved.camera ? { camera: object(saved.camera) as unknown as Camera } : {}),
    themes: Object.fromEntries(Object.entries(themes).filter(([, theme]) => isFrameTheme(theme))) as Record<
      string,
      FrameTheme
    >,
  };
};

/**
 * Reads and writes one canvas's layout. Frame positions go to the project's shared layout through `layout.read`
 * and `layout.update`; the camera and frame themes stay in a device preference.
 */
export const createLayoutSource = (input: {
  canvas: CanvasDefinition;
  preferences: Preferences;
  readPositions: () => Promise<{ positions: Layout["positions"] }>;
  writePositions: (positions: Layout["positions"]) => Promise<unknown>;
}) => {
  const { canvas, preferences } = input;
  let view: ViewState | undefined;
  const loadView = async () => {
    view = readViewState(await preferences.get(preferenceName(canvas), scope));
    return view;
  };
  return {
    async read(): Promise<Layout> {
      const [shared, device] = await Promise.all([input.readPositions(), loadView()]);
      return readLayout({ version: 1, ...device, positions: shared.positions }, canvas.items);
    },
    async write(change: LayoutChange) {
      const writes: Promise<unknown>[] = [];
      if (change.positions && Object.keys(change.positions).length) writes.push(input.writePositions(change.positions));
      if (change.camera || (change.themes && Object.keys(change.themes).length)) {
        const current = view ?? (await loadView());
        const camera = change.camera ?? current.camera;
        view = { ...(camera ? { camera } : {}), themes: { ...current.themes, ...change.themes } };
        writes.push(preferences.set(preferenceName(canvas), structuredClone({ ...view }), scope));
      }
      await Promise.all(writes);
    },
  };
};
