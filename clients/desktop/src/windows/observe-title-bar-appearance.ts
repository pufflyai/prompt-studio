import type { TitleBarAppearance } from "./title-bar-appearance";

// Each mounted project owns a title bar. Inactive projects remain in document order with zero height.
export const renderedTitleBar = <T extends { clientHeight: number }>(bars: Iterable<T>) => {
  for (const bar of bars) if (bar.clientHeight > 0) return bar;
};

// The renderer owns the title bar dimensions and theme. Native controls must
// share that geometry so their icons stay centered beside the project tabs.
export const observeTitleBarAppearance = (update: (appearance: TitleBarAppearance) => void) => {
  let observed: Element | undefined;
  const sync = () => {
    const titleBar = renderedTitleBar(document.querySelectorAll("[data-window-title-bar]"));
    if (!titleBar) {
      // The next workbench may still be mounting. Do not send an invalid zero-height overlay.
      mounted.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
      return;
    }
    mounted.disconnect();
    if (observed !== titleBar) {
      size.disconnect();
      size.observe(titleBar);
      observed = titleBar;
    }
    const style = getComputedStyle(titleBar);
    update({ color: style.backgroundColor, symbolColor: style.color, height: titleBar.clientHeight });
  };

  const size = new ResizeObserver(sync);
  const mounted = new MutationObserver(sync);
  const theme = new MutationObserver(sync);
  for (const element of [document.documentElement, document.body]) {
    theme.observe(element, { attributes: true, attributeFilter: ["class", "style"] });
  }
  sync();
  window.addEventListener("focus", sync);

  return () => {
    mounted.disconnect();
    theme.disconnect();
    size.disconnect();
    window.removeEventListener("focus", sync);
  };
};
