import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Tree, TreeItem, TreeItemLabel } from "@ui-sdk/react/tree";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "./icon-button";

export interface NestedTreeItem {
  value: string;
  label: string;
  icon?: ReactNode;
  children?: readonly NestedTreeItem[];
  disabled?: boolean;
}

export interface NestedTreeNavigationProps {
  label: string;
  items: readonly NestedTreeItem[];
  value?: string | null;
  onSelect: (value: string) => void;
}

interface NavigationHistory {
  trail: string[];
  depth: number;
}

const levelsFor = (label: string, items: readonly NestedTreeItem[], trail: readonly string[]) => {
  const levels = [{ label, items, branch: "" }];
  for (const value of trail) {
    const branch = levels.at(-1)?.items.find((item) => item.value === value);
    if (!branch?.children || branch.disabled) break;
    levels.push({ label: branch.label, items: branch.children, branch: branch.value });
  }
  return levels;
};

export const NestedTreeNavigation = ({ label, items, value = null, onSelect }: NestedTreeNavigationProps) => {
  const [history, setHistory] = useState<NavigationHistory>({ depth: 0, trail: [] });
  const panels = useRef<HTMLDivElement>(null);
  const focusRequest = useRef<{ item?: string }>(null);
  const levels = levelsFor(label, items, history.trail);
  const depth = Math.min(history.depth, levels.length - 1);

  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    focusRequest.current = null;
    const active = panels.current?.querySelector<HTMLElement>("[data-nav-active]");
    const rows = [...(active?.querySelectorAll<HTMLElement>("[data-nav-item]:not([aria-disabled=true])") ?? [])];
    const next = rows.find((row) => row.dataset.navItem === request.item) ?? rows[0] ?? active?.querySelector("button");
    next?.focus({ preventScroll: true });
  });

  const back = () => {
    if (depth === 0) return;
    focusRequest.current = { item: levels[depth].branch };
    setHistory((previous) => ({ ...previous, depth: depth - 1 }));
  };

  const activate = (item: NestedTreeItem) => {
    if (item.disabled) return;
    if (!item.children) {
      onSelect(item.value);
      return;
    }

    focusRequest.current = {};
    setHistory((previous) => ({
      depth: depth + 1,
      trail: previous.trail[depth] === item.value ? previous.trail : [...previous.trail.slice(0, depth), item.value],
    }));
  };

  return (
    <nav
      aria-label={label}
      className="pstdio-nested-navigation"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || depth === 0 || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        back();
      }}
    >
      <div
        ref={panels}
        className="pstdio-nested-navigation-track"
        style={{ "--pstdio-nav-depth": depth } as CSSProperties}
      >
        {levels.map((level, index) => (
          <section
            key={JSON.stringify(history.trail.slice(0, index))}
            className="pstdio-nested-navigation-page"
            data-nav-active={index === depth || undefined}
            inert={index !== depth}
            aria-hidden={index !== depth || undefined}
          >
            <header className="pstdio-nested-navigation-header">
              {index > 0 && (
                <IconButton aria-label={`Back to ${levels[index - 1].label}`} data-variant="ghost" onClick={back}>
                  <ChevronLeft className="pstdio-nested-navigation-chevron" aria-hidden="true" />
                </IconButton>
              )}
              <h3>{level.label}</h3>
            </header>
            <ScrollArea className="pstdio-nested-navigation-scroll">
              <ScrollAreaViewport>
                <ScrollAreaContent>
                  <Tree
                    aria-label={level.label}
                    className="pstdio-tree"
                    data-flat
                    data-section
                    value={value}
                    items={level.items.map(({ value, label, disabled }) => ({ value, label, disabled }))}
                    onAction={(next) => {
                      const item = level.items.find((entry) => entry.value === next);
                      if (index === depth && item) activate(item);
                    }}
                  >
                    {level.items.map((item) => (
                      <TreeItem
                        key={item.value}
                        value={item.value}
                        label={item.label}
                        disabled={item.disabled}
                        data-nav-item={item.value}
                        aria-description={item.children ? "Opens subnavigation" : undefined}
                      >
                        <TreeItemLabel>
                          {item.icon}
                          <span>{item.label}</span>
                          {item.children && (
                            <ChevronRight
                              className="pstdio-nested-navigation-chevron pstdio-nested-navigation-next"
                              aria-hidden="true"
                            />
                          )}
                        </TreeItemLabel>
                      </TreeItem>
                    ))}
                  </Tree>
                </ScrollAreaContent>
              </ScrollAreaViewport>
              <ScrollAreaScrollbar>
                <ScrollAreaThumb />
              </ScrollAreaScrollbar>
            </ScrollArea>
          </section>
        ))}
      </div>
    </nav>
  );
};
