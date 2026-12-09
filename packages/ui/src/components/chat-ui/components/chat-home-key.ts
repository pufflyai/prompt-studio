/** The parts of an element the Home decision reads, so it can be tested without a DOM. */
export interface HomeKeyNode {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
  parentElement: HomeKeyNode | null;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface HomeKeyEvent {
  key: string;
  defaultPrevented: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  target: HomeKeyNode | null;
}

const NON_TEXT_INPUTS = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

const isTextEntry = (node: HomeKeyNode) =>
  node.isContentEditable === true ||
  node.tagName === "TEXTAREA" ||
  node.tagName === "SELECT" ||
  (node.tagName === "INPUT" && !NON_TEXT_INPUTS.has(node.type ?? "text"));

/**
 * Whether the conversation should take a Home key press and jump to its start itself, instead of letting the
 * browser animate there (rows measured during that animation get applied again once it stops, leaving the reader
 * below the first row).
 *
 * It leaves the key alone when there is nothing to scroll or the conversation is already at its start (so
 * follow-to-bottom keeps working), in text entry, and when a scrolled box inside the conversation (a long tool
 * output) would take Home natively. With focus on the page itself, it takes the key only when the last pointer
 * press was inside the conversation, which is where the browser would scroll.
 */
export const shouldJumpToStart = (event: HomeKeyEvent, viewport: HomeKeyNode, pointerInViewport: boolean) => {
  if (event.key !== "Home" || event.defaultPrevented) return false;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  if (viewport.scrollHeight <= viewport.clientHeight || viewport.scrollTop <= 0) return false;
  const target = event.target;
  if (!target) return false;
  if (target.tagName === "BODY" || target.tagName === "HTML") return pointerInViewport;
  if (isTextEntry(target)) return false;
  for (let node: HomeKeyNode | null = target; node; node = node.parentElement) {
    if (node === viewport) return true;
    if (node.scrollTop > 0) return false;
  }
  return false;
};
