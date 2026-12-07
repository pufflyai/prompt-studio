/** @jsxImportSource @emotion/react */
import {
  type ComponentPropsWithRef,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { RegionSettingsContext } from "./mode";
import { navigation, panel } from "./styles";
import type { WorkbenchTabRegion } from "./tab-destination";

export interface PanelProps extends ComponentPropsWithRef<"section"> {
  header?: ReactNode;
  navigation?: boolean;
  tabRegion?: WorkbenchTabRegion;
  activeTab?: string | null;
}

export const Panel = ({
  header,
  navigation: isNavigation,
  activeTab: active,
  tabRegion,
  children,
  ref,
  ...props
}: PanelProps) => {
  const root = useRef<HTMLElement>(null);
  const setRoot = useCallback(
    (element: HTMLElement | null) => {
      root.current = element;
      if (typeof ref === "function") {
        const dispose = ref(element);
        if (dispose)
          return () => {
            root.current = null;
            dispose();
          };
      } else if (ref) ref.current = element;
    },
    [ref],
  );
  useEffect(() => {
    const list = root.current?.querySelector<HTMLElement>(
      ':scope > [data-slot="tabs"] > [data-tab-tray] > [role=tablist]',
    );
    if (!list) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY || list.scrollWidth <= list.clientWidth)
        return;
      const unit = [1, parseFloat(getComputedStyle(list).fontSize), list.clientWidth][event.deltaMode] ?? 1;
      const start = list.scrollLeft;
      const direction = getComputedStyle(list).direction === "rtl" ? -1 : 1;
      list.scrollLeft += direction * event.deltaY * unit;
      if (list.scrollLeft !== start) event.preventDefault();
    };
    list.addEventListener("wheel", onWheel, { passive: false });
    return () => list.removeEventListener("wheel", onWheel);
  }, []);
  useLayoutEffect(() => {
    if (!active) return;
    const tab = root.current?.querySelector<HTMLElement>(
      `:scope > [data-slot="tabs"] > [data-tab-tray] [data-tab-value="${CSS.escape(active)}"]`,
    );
    const item = tab?.closest<HTMLElement>("[data-closable-tab]");
    const list = item?.parentElement;
    if (!item || !list) return;
    // Keep reveal local to the strip, including after a resize. Scrolling its ancestors moves the entire workspace.
    const reveal = () => {
      const viewport = list.getBoundingClientRect();
      const bounds = item.getBoundingClientRect();
      if (bounds.left < viewport.left) list.scrollLeft += bounds.left - viewport.left;
      else if (bounds.right > viewport.right) list.scrollLeft += bounds.right - viewport.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    observer.observe(item);
    return () => observer.disconnect();
  }, [active]);
  const showHeader = useContext(RegionSettingsContext).showHeader !== false && Boolean(header);
  const Element = isNavigation ? "nav" : "section";
  return (
    <Element
      {...props}
      data-workbench-pane={tabRegion}
      ref={setRoot}
      css={[panel, isNavigation && navigation]}
      data-has-header={showHeader ? "" : undefined}
    >
      {showHeader && <div data-panel-handle>{header}</div>}
      {children}
    </Element>
  );
};
