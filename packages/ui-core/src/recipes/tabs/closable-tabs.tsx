/** @jsxImportSource @emotion/react */

import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import type { DocumentTab } from "./document-tab";
import { closableTabItem, TabCloseButton } from "./tab-close";

export interface ClosableTabsProps {
  tabs: readonly DocumentTab[];
  value: string | null;
  onValueChange: (value: string | null) => void;
  onClose: (id: string) => void;
  label?: string;
  empty?: ReactNode;
  focusWhenEmpty?: () => HTMLElement | null;
}

export const ClosableTabs = ({
  tabs,
  value,
  onValueChange,
  onClose,
  label = "Open documents",
  empty,
  focusWhenEmpty,
}: ClosableTabsProps) => {
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const pending = useRef<string>(null);

  useLayoutEffect(() => {
    if (!pending.current || tabs.some(({ id }) => id === pending.current)) return;
    pending.current = null;
    if (value) triggers.current.get(value)?.focus();
    else focusWhenEmpty?.()?.focus();
  }, [value, tabs, focusWhenEmpty]);

  const close = (id: string) => {
    pending.current = id;
    onClose(id);
  };

  if (!tabs.length) return empty;
  return (
    <Tabs value={value} onValueChange={onValueChange}>
      <TabsList aria-label={label} data-size="sm">
        {tabs.map(({ id, title, icon }) => (
          <div key={id} role="presentation" data-closable-tab css={closableTabItem}>
            <TabsTab
              value={id}
              aria-keyshortcuts="Delete"
              ref={(element) => {
                if (element) triggers.current.set(id, element);
                else triggers.current.delete(id);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Delete") return;
                event.preventDefault();
                event.stopPropagation();
                close(id);
              }}
            >
              {icon} {title}
            </TabsTab>
            <TabCloseButton title={title} onClose={() => close(id)} />
          </div>
        ))}
      </TabsList>
      {tabs.map(({ id, content }) => (
        <TabsPanel key={id} value={id}>
          {content}
        </TabsPanel>
      ))}
    </Tabs>
  );
};
