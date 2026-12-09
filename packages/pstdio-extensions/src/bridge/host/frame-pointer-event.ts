import type { WebviewPointerEvent } from "../contract";
export const dispatchFramePointerEvent = (iframe: HTMLIFrameElement, event: WebviewPointerEvent) => {
  const bounds = iframe.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  // Outside-interaction layers need the host iframe as their target, including
  // when the iframe belongs to the menu itself. Guest DOM stays sandboxed.
  iframe.dispatchEvent(
    new PointerEvent(event.type, {
      ...event,
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: bounds.left + event.clientX * (bounds.width / iframe.clientWidth),
      clientY: bounds.top + event.clientY * (bounds.height / iframe.clientHeight),
    }),
  );
};
