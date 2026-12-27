import { expect, test } from "bun:test";
import { watchInitialResource } from "./use-initial-resource";

const observe = (alreadyVisible = false) => {
  let visible = alreadyVisible;
  let changed: (() => void) | undefined;
  let frame: FrameRequestCallback | undefined;
  let deadline: (() => void) | undefined;
  let mounts = 0;
  const events = new EventTarget();
  const view = Object.assign(events, {
    MutationObserver: class {
      constructor(read: () => void) {
        changed = read;
      }
      observe() {}
      disconnect() {
        changed = undefined;
      }
    },
    requestAnimationFrame: (read: FrameRequestCallback) => {
      frame = read;
      return 1;
    },
    cancelAnimationFrame: () => {
      frame = undefined;
    },
    setTimeout: (callback: () => void) => {
      deadline = callback;
      return 2;
    },
    clearTimeout: () => {
      deadline = undefined;
    },
  });
  const main = { querySelector: () => (visible ? {} : null) };
  const root = { ownerDocument: { defaultView: view }, querySelector: () => main };
  const stop = watchInitialResource(root as unknown as HTMLElement, () => mounts++);
  return {
    stop,
    count: () => mounts,
    ready() {
      visible = true;
      changed?.();
    },
    input: (type: string) => events.dispatchEvent(new Event(type)),
    paint: () => frame?.(0),
    expire: () => deadline?.(),
  };
};

for (const visible of [true, false]) {
  test(`the restored resource can paint before secondary panels mount (initially visible: ${visible})`, () => {
    const load = observe(visible);
    load.ready();
    load.paint();
    expect(load.count()).toBe(0);
    load.paint();
    load.expire();
    load.input("keydown");
    expect(load.count()).toBe(1);
  });
}

test("a stalled or unsupported view cannot hold the shell behind a network response", () => {
  const load = observe();
  load.expire();
  expect(load.count()).toBe(1);
  load.ready();
  load.paint();
  load.paint();
  expect(load.count()).toBe(1);
});

for (const type of ["keydown", "pointerdown"]) {
  test(`${type} releases the shell immediately and cancels the queued frame`, () => {
    const load = observe(true);
    load.input(type);
    expect(load.count()).toBe(1);
    load.paint();
    load.paint();
    load.input(type);
    load.expire();
    expect(load.count()).toBe(1);
  });
}

test("disposing a pending workbench cancels every release path", () => {
  const load = observe(true);
  load.stop?.();
  load.input("pointerdown");
  load.input("keydown");
  load.expire();
  load.paint();
  load.paint();
  expect(load.count()).toBe(0);
});
