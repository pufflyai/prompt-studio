import { createContext, type ReactNode, startTransition, useContext, useEffect, useRef, useState } from "react";

export const InitialResourcePending = createContext(false);

export const WorkbenchChrome = ({ children }: { children: ReactNode }) =>
  useContext(InitialResourcePending) ? null : children;

// Only a restored resource competes with the initial panel mounts. Keep the
// layout and its live main slot in place, then add peripheral views once.
export const useInitialResource = (prioritize: boolean) => {
  const root = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(prioritize);
  useEffect(() => {
    const node = root.current;
    if (!pending || !node) return;
    return watchInitialResource(node, () => startTransition(() => setPending(false)));
  }, [pending]);
  return { root, pending };
};

export const watchInitialResource = (node: HTMLElement, show: () => void) => {
  const win = node.ownerDocument.defaultView;
  if (!win) {
    show();
    return;
  }
  let frame = 0;
  const cleanup = () => {
    observer.disconnect();
    win.cancelAnimationFrame(frame);
    win.clearTimeout(deadline);
    win.removeEventListener("keydown", finish, true);
    win.removeEventListener("pointerdown", finish, true);
  };
  function finish() {
    cleanup();
    show();
  }
  // Release the rest of the shell on interaction or a local deadline even
  // if the renderer never resolves, fails, or contains no editable content.
  const deadline = win.setTimeout(finish, 1250);
  win.addEventListener("keydown", finish, true);
  win.addEventListener("pointerdown", finish, true);
  const main = node.querySelector('[data-workbench-region="main"]') ?? node;
  const check = () => {
    if (!main.querySelector('[contenteditable="true"], [role="grid"], iframe, textarea')) return;
    observer.disconnect();
    frame = win.requestAnimationFrame(() => {
      frame = win.requestAnimationFrame(finish);
    });
  };
  const observer = new win.MutationObserver(check);
  observer.observe(main, { childList: true, subtree: true, attributeFilter: ["contenteditable"] });
  check();
  return cleanup;
};
