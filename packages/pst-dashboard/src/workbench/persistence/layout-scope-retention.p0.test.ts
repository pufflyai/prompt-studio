import { expect, test } from "bun:test";
import { createDefaultWorkbenchLayout } from "../model";
import { createLocalStorageLayoutPersistence } from "./local-storage-layout-persistence";

const createStore = () => {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
};

test("transforming a project's layouts leaves other projects unchanged", () => {
  const persistence = createLocalStorageLayoutPersistence({
    namespace: "canonical",
    storage: createStore(),
    debounceMs: 0,
  });
  const layout = createDefaultWorkbenchLayout();
  const scope = (project: string, mode: string) => `workbench-mode:${JSON.stringify([project, mode])}`;
  try {
    for (const [project, mode] of [
      ["one", "edit"],
      ["one", "review"],
      ["two", "edit"],
    ] as const)
      persistence.setLayout(layout, scope(project, mode));
    expect(persistence.listScopes?.("one")).toHaveLength(2);
    persistence.transformLayouts?.("one", () => undefined);
    expect(persistence.listScopes?.("one")).toEqual([]);
    expect(persistence.getLayout(scope("two", "edit"))).toEqual(layout);
  } finally {
    persistence.dispose?.();
  }
});

test("a disposed layout adapter cannot resume writes or change saved layouts", () => {
  const storage = createStore();
  const persistence = createLocalStorageLayoutPersistence({ namespace: "closed", storage, debounceMs: 0 });
  const layout = createDefaultWorkbenchLayout();
  persistence.setLayout(layout, "project/one");
  persistence.dispose?.();
  persistence.setLayout({ ...layout, activeWidgetId: "late" }, "project/one");
  persistence.transformLayouts?.("one", () => undefined);
  expect(persistence.getLayout("project/one")).toEqual(layout);
});

test("a failed layout flush retires the adapter and releases its pagehide listener", () => {
  const saved = createStore();
  let quota = true;
  const storage = {
    ...saved,
    setItem(key: string, value: string) {
      if (quota) throw new Error("quota exceeded");
      saved.setItem(key, value);
    },
  };
  const listeners = new Set<() => void>();
  const persistence = createLocalStorageLayoutPersistence({
    namespace: "failed",
    storage,
    eventTarget: {
      addEventListener: (_type, listener) => void listeners.add(listener),
      removeEventListener: (_type, listener) => void listeners.delete(listener),
    },
  });
  const layout = createDefaultWorkbenchLayout();
  persistence.setLayout(layout, "project/one");
  expect(() => persistence.dispose?.()).toThrow("quota exceeded");
  expect(listeners.size).toBe(0);
  quota = false;
  persistence.setLayout({ ...layout, activeWidgetId: "late" }, "project/one");
  persistence.flush?.();
  expect(persistence.getLayout("project/one")).toBeUndefined();
});
