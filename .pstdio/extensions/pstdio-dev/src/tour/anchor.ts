export type Rect = { x: number; y: number; width: number; height: number };
export type AnchorEvent = { rect: Rect | null } | { clicked: true } | { invalid: true };
export type TrackingMode = "active" | "observe";

const visible = (el: Element) => {
  if (el.closest("[inert],[hidden]") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    return false;
  const { width, height } = el.getBoundingClientRect();
  return width > 0 && height > 0;
};

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

function visiblePart(el: Element, bounds: Rect) {
  let rect = intersect(bounds, { x: 0, y: 0, width: innerWidth, height: innerHeight });
  for (let parent = el.parentElement; rect && parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipX = style.overflowX !== "visible";
    const clipY = style.overflowY !== "visible";
    if ((!clipX && !clipY) || style.display === "contents") continue;
    const box = parent.getBoundingClientRect();
    rect = intersect(rect, {
      x: clipX ? box.left + parent.clientLeft : rect.x,
      y: clipY ? box.top + parent.clientTop : rect.y,
      width: clipX ? parent.clientWidth : rect.width,
      height: clipY ? parent.clientHeight : rect.height,
    });
  }
  return rect;
}

export function watchAnchor(
  selector: string,
  send: (message: AnchorEvent, target?: Element) => void,
  mode: TrackingMode,
) {
  let target: Element | undefined;
  let previous: Rect | null | undefined;
  let origin: Rect | undefined;
  let done = false;
  const update = () => {
    if (done) return;
    const last = target;
    if (!target?.isConnected || !visible(target) || !target.matches(selector)) {
      try {
        target = Array.from(document.querySelectorAll(selector)).find(visible);
      } catch {
        send({ invalid: true });
        stop();
        return;
      }
      if (mode === "active") target?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    }
    // Clicking Next outside a transient menu would dismiss it and hide the next control.
    const transient =
      mode === "observe" &&
      target?.closest('[data-scope="popover"][data-part="content"],[role="menu"],[role="listbox"]');
    const bounds = transient ? undefined : target?.getBoundingClientRect();
    const rect = target && bounds ? visiblePart(target, bounds) : null;
    if (
      origin?.x !== bounds?.x ||
      origin?.y !== bounds?.y ||
      previous?.x !== rect?.x ||
      previous?.y !== rect?.y ||
      previous?.width !== rect?.width ||
      previous?.height !== rect?.height ||
      previous === undefined ||
      last !== target
    ) {
      origin = bounds;
      previous = rect;
      send({ rect }, target);
    }
  };
  const activate = () => {
    stop();
    // Let the original control handle the gesture before the next step resolves.
    queueMicrotask(() => send({ clicked: true }));
  };
  const clicked = (event: MouseEvent) => {
    if (event.isTrusted && target && event.composedPath().includes(target)) activate();
  };
  // Status bar popovers handle Enter and Space directly without dispatching a click.
  const opened = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.repeat || !["Enter", " "].includes(event.key)) return;
    const trigger = target;
    if (!trigger || event.target !== trigger || trigger.getAttribute("aria-expanded") !== "false") return;
    requestAnimationFrame(() => {
      if (!done && trigger === target && trigger.getAttribute("aria-expanded") === "true") activate();
    });
  };
  const timer = window.setInterval(update, 100);
  const stop = () => {
    done = true;
    clearInterval(timer);
    document.removeEventListener("click", clicked, true);
    document.removeEventListener("keydown", opened, true);
    window.removeEventListener("scroll", update, true);
    window.removeEventListener("resize", update);
  };
  if (mode === "active") {
    document.addEventListener("click", clicked, true);
    document.addEventListener("keydown", opened, true);
  }
  window.addEventListener("scroll", update, true);
  window.addEventListener("resize", update);
  update();
  return stop;
}
