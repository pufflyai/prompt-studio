import type { WebviewPaintRect, WebviewPaintSnapshot } from "../contract/paint-snapshot";

/** Capture presentation, never executable markup or form state. Traversal and payload are bounded. */
export const capturePaintSnapshot = (mount: HTMLElement, fresh: boolean, useful: boolean, generation: string) => {
  const rects: WebviewPaintRect[] = [];
  const width = window.innerWidth;
  const height = window.innerHeight;
  const walker = document.createTreeWalker(mount, NodeFilter.SHOW_ELEMENT);
  let visited = 0;
  let textSize = 0;
  while (walker.nextNode() && visited++ < 2500 && rects.length < 1000) {
    const node = walker.currentNode as HTMLElement;
    if (node.closest("input,textarea,select,script,style,[contenteditable],[data-private]")) continue;
    if (node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) continue;
    const bounds = node.getBoundingClientRect();
    if (
      !bounds.width ||
      !bounds.height ||
      bounds.bottom <= 0 ||
      bounds.right <= 0 ||
      bounds.top >= height ||
      bounds.left >= width
    )
      continue;
    const style = getComputedStyle(node);
    if (style.visibility !== "visible" || style.display === "none" || style.opacity === "0") continue;
    const text = [...node.childNodes]
      .filter((child) => child.nodeType === Node.TEXT_NODE)
      .map((child) => child.textContent ?? "")
      .join("")
      .trim();
    textSize += text.length;
    if (textSize > 128 * 1024) break;
    if (!text && style.backgroundColor === "rgba(0, 0, 0, 0)") continue;
    rects.push({
      x: Math.max(0, bounds.x),
      y: Math.max(0, bounds.y),
      width: Math.min(width, bounds.width),
      height: Math.min(height, bounds.height),
      text,
      color: style.color,
      background: style.backgroundColor,
      fontSize: Number.parseFloat(style.fontSize),
      fontWeight: Number.parseInt(style.fontWeight, 10) || 400,
    });
  }
  return { width, height, fresh, useful, generation, rects } satisfies WebviewPaintSnapshot;
};

export const observePaintSnapshots = (
  mount: HTMLElement,
  send: (snapshot: WebviewPaintSnapshot) => void,
  isVisible: () => boolean,
  generation: string,
) => {
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fresh = false;
  let useful = false;
  let stopped = false;
  const changed = () => {
    if (stopped || timer || !isVisible()) return;
    timer = setTimeout(() => {
      timer = undefined;
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (!stopped && isVisible()) send(capturePaintSnapshot(mount, fresh, useful, generation));
        });
      });
    }, 100);
  };
  const observer = new MutationObserver(changed);
  observer.observe(mount, { childList: true, subtree: true, characterData: true });
  changed();
  return {
    value(hasData: boolean, isFresh: boolean) {
      useful = hasData;
      fresh = isFresh;
      changed();
    },
    dispose() {
      stopped = true;
      observer.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    },
  };
};
