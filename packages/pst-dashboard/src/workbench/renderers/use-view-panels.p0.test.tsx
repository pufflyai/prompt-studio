import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, type ResourceRef, type WorkbenchPanelRenderInput } from "../model";
import { createLocalStorageWorkbenchPersistence } from "../persistence/local-storage-persistence";
import { useViewPanels, type ViewPanelChild } from "./use-view-panels";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const original = { act: environment.IS_REACT_ACT_ENVIRONMENT, observer: globalThis.ResizeObserver };
const observers = new Set<(width: number) => void>();
let renderer: ReactTestRenderer | undefined;
let current: ReturnType<typeof useViewPanels>;

class TestResizeObserver {
  notify: (width: number) => void;
  constructor(callback: ResizeObserverCallback) {
    this.notify = (width) => callback([{ contentRect: { width } } as ResizeObserverEntry], this);
  }
  observe() {
    observers.add(this.notify);
  }
  unobserve() {}
  disconnect() {
    observers.delete(this.notify);
  }
}

beforeEach(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = TestResizeObserver;
});
const unmount = async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
};
afterEach(async () => {
  await unmount();
  environment.IS_REACT_ACT_ENVIRONMENT = original.act;
  globalThis.ResizeObserver = original.observer;
});

const panel = (id: string, side: "left" | "right", defaultOpen?: boolean): ViewPanelChild => ({
  kind: "panel",
  id,
  side,
  defaultOpen,
  view: { kind: "view", id },
});
const Probe = (props: {
  workbench: ReturnType<typeof createWorkbench>;
  panels: ViewPanelChild[];
  file?: string;
  instanceId?: string;
}) => {
  const { workbench, panels, file, instanceId = "tab" } = props;
  const resource: ResourceRef = { type: "workspace", id: "one", metadata: file ? { workspaceFilePath: file } : {} };
  const input = { workbench, instance: { instanceId, resource } } as WorkbenchPanelRenderInput;
  current = useViewPanels(input, "files", panels, resource);
  return <div ref={current.ref} />;
};
const render = async (props: Parameters<typeof Probe>[0]) =>
  act(async () => {
    if (renderer) renderer.update(<Probe {...props} />);
    else renderer = create(<Probe {...props} />, { createNodeMock: () => ({}) });
  });
const resize = (width: number) =>
  act(async () => {
    for (const notify of [...observers]) notify(width);
  });
const open = () => current.open.map(({ id }) => id);

test("a narrow view shows its body until the user opens a panel, and widening restores the wide panels", async () => {
  const [left, right] = [panel("left", "left", true), panel("right", "right", true)];
  await render({ workbench: createWorkbench(), panels: [left, right] });
  expect(open()).toEqual(["left", "right"]);
  await resize(500);
  expect(open()).toEqual([]);
  await act(async () => current.toggle(right));
  expect(open()).toEqual(["right"]);
  await act(async () => current.toggle(right));
  expect(open()).toEqual([]);
  await resize(1000);
  expect(open()).toEqual(["left", "right"]);
  // A hidden tab reports no width. It must not close its panels.
  await resize(0);
  expect(open()).toEqual(["left", "right"]);
});

test("panels that open by default leave the body room, unless the user opens them", async () => {
  const [left, right] = [panel("left", "left", true), panel("right", "right", true)];
  await render({ workbench: createWorkbench(), panels: [left, right] });
  await resize(800);
  expect(open()).toEqual(["left"]);
  await act(async () => current.toggle(right));
  expect(open()).toEqual(["left", "right"]);
});

test("a narrow workspace file view offers its tree until a file is chosen", async () => {
  const workbench = createWorkbench();
  workbench.views.registerView({
    id: "files",
    title: "Files",
    body: { kind: "file", documentKey: () => "file", load: () => ({}) },
  });
  const panels = [panel("tree", "left", true)];
  await render({ workbench, panels });
  await resize(500);
  expect(open()).toEqual(["tree"]);
  await render({ workbench, panels, file: "src/app.ts" });
  expect(open()).toEqual([]);
  await act(async () => current.toggle(panels[0]!));
  expect(open()).toEqual(["tree"]);
  await render({ workbench, panels, file: "src/other.ts" });
  expect(open()).toEqual([]);
  // Choosing a file keeps its tree wherever both fit, even with less room than other panels ask for.
  await render({ workbench, panels });
  await resize(600);
  expect(open()).toEqual(["tree"]);
  await render({ workbench, panels, file: "src/app.ts" });
  expect(open()).toEqual(["tree"]);
});

test("panel choices survive a reload and a change of page scope, while narrow choices stay temporary", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
  const [left, right] = [panel("left", "left", true), panel("right", "right")];
  const start = async () => {
    const workbench = createWorkbench(createLocalStorageWorkbenchPersistence({ namespace: "test", storage }));
    await render({ workbench, panels: [left, right] });
    return workbench;
  };
  const first = await start();
  await act(async () => current.toggle(left));
  await act(async () => current.toggle(right));
  expect(open()).toEqual(["right"]);
  // Navigating Main changes the saved scope while a view beside it stays open.
  await act(async () => first.panelMenuState.setPersistenceScope("another page"));
  expect(open()).toEqual(["right"]);
  await act(async () => first.panelMenuState.setPersistenceScope(undefined));
  await resize(500);
  await act(async () => current.toggle(left));
  expect(open()).toEqual(["left"]);
  await unmount();
  await start();
  expect(open()).toEqual(["right"]);
});

test("the next resource starts with the panel people last opened, in any page scope and without changing other tabs", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  } as Storage;
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  try {
    const workbench = createWorkbench();
    const panels = [panel("properties", "right")];
    const show = (instanceId: string) => render({ workbench, panels, instanceId });
    await show("ticket");
    // Another tab of this view records its choice while this one stays open.
    storage.setItem("view-panels-open:files", JSON.stringify({ properties: true }));
    await show("ticket");
    expect(open()).toEqual([]);
    await act(async () => current.toggle(panels[0]!));
    // Main keeps saved choices for each resource.
    await act(async () => workbench.panelMenuState.setPersistenceScope("page/resource/file"));
    await show("file");
    expect(open()).toEqual(["properties"]);
    await act(async () => current.toggle(panels[0]!));
    expect(open()).toEqual([]);
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("closing the tree beside a file keeps it where no file is open", async () => {
  const workbench = createWorkbench();
  workbench.views.registerView({
    id: "files",
    title: "Files",
    body: { kind: "file", documentKey: () => "file", load: () => ({}) },
  });
  const panels = [panel("tree", "left", true)];
  await render({ workbench, panels, file: "src/app.ts" });
  await resize(1000);
  await act(async () => current.toggle(panels[0]!));
  expect(open()).toEqual([]);
  await render({ workbench, panels });
  expect(open()).toEqual(["tree"]);
  await act(async () => current.toggle(panels[0]!));
  expect(open()).toEqual([]);
});

test("panels can open and close in a sandbox that denies browser storage", async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("Storage access denied", "SecurityError");
    },
  });
  try {
    const properties = panel("properties", "right");
    await render({ workbench: createWorkbench(), panels: [properties] });
    expect(open()).toEqual([]);
    await act(async () => current.toggle(properties));
    expect(open()).toEqual(["properties"]);
    await act(async () => current.toggle(properties));
    expect(open()).toEqual([]);
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
