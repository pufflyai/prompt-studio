import { movePanelHost } from "../region/move-panel-host";

export const previewRetainedSidePanel = (host: HTMLDivElement | null, slot: HTMLDivElement | null) => {
  if (!host || !slot || host.parentElement === slot) return;
  if (typeof slot.moveBefore === "function" || !host.querySelector("iframe")) {
    movePanelHost(host, slot);
    return;
  }

  // Older WebKit reloads iframes moved with appendChild. Show the still-connected floating panel
  // at the preview bounds until the pointer gesture ends. Its accessibility state remains closed.
  const floating = host.closest<HTMLElement>('[role="dialog"][data-workbench-panel="side"]');
  const target = slot.closest<HTMLElement>("[data-collapsed]");
  if (!floating || !target) return;

  const previewStyles = {
    right: "auto",
    bottom: "auto",
    margin: "0",
    "max-width": "none",
    "max-height": "none",
    opacity: "1",
    translate: "none",
    transform: "none",
    transition: "none",
    "pointer-events": "none",
  };
  const previous = new Map<string, { value: string; priority: string }>();
  const set = (property: string, value: string) => {
    if (!previous.has(property)) {
      previous.set(property, {
        value: floating.style.getPropertyValue(property),
        priority: floating.style.getPropertyPriority(property),
      });
    }
    floating.style.setProperty(property, value);
  };
  for (const [property, value] of Object.entries(previewStyles)) set(property, value);
  const align = () => {
    const { x, y, width, height } = target.getBoundingClientRect();
    set("left", `${x}px`);
    set("top", `${y}px`);
    set("width", `${width}px`);
    set("height", `${height}px`);
    set("visibility", width > 0 && height > 0 ? "visible" : "hidden");
  };
  align();
  const observer = new ResizeObserver(align);
  observer.observe(target);
  return () => {
    observer.disconnect();
    for (const [property, { value, priority }] of previous) {
      if (value) floating.style.setProperty(property, value, priority);
      else floating.style.removeProperty(property);
    }
  };
};
