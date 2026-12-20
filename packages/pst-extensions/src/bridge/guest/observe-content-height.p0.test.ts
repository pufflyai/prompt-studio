import { expect, test } from "bun:test";
import { observeContentHeight } from "./observe-content-height";

test("clipped status popovers can report newly mounted content before resize delivery", () => {
  const originalResize = globalThis.ResizeObserver;
  const originalMutation = globalThis.MutationObserver;
  let onMutation: (() => void) | undefined;
  const mount = { style: {}, getBoundingClientRect: () => ({ height: 153.5 }) } as HTMLElement;
  const reports: number[] = [];
  const widths: number[] = [];
  try {
    globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    globalThis.MutationObserver = class {
      constructor(callback: () => void) {
        onMutation = callback;
      }
      observe() {}
      disconnect() {
        onMutation = undefined;
      }
    } as unknown as typeof MutationObserver;
    const stopSettings = observeContentHeight(mount, (height) => reports.push(height), "content-height");
    expect(onMutation).toBeUndefined();
    stopSettings();
    const stopPopover = observeContentHeight(
      mount,
      (height) => reports.push(height),
      "bounded-height",
      (width) => widths.push(width),
    );
    mount.style.minWidth = "800px";
    Object.assign(mount, { ownerDocument: { defaultView: { getComputedStyle: () => mount.style } } });
    onMutation?.();
    mount.style.minWidth = "";

    onMutation?.();
    onMutation?.();
    expect(widths).toEqual([800, 0]);
    expect(reports).toEqual([154]);
    stopPopover();
    expect(onMutation).toBeUndefined();
    // A replacement compact guest must clear the width retained by the host.
    const replacement = observeContentHeight(
      mount,
      () => {},
      "bounded-height",
      (width) => widths.push(width),
    );
    onMutation?.();
    expect(widths).toEqual([800, 0, 0]);
    replacement();
  } finally {
    globalThis.ResizeObserver = originalResize;
    globalThis.MutationObserver = originalMutation;
  }
});
