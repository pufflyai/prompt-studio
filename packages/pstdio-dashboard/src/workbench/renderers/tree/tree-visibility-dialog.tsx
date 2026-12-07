import { SearchModalContent, type TreeVisibilityItem, useUiPortalContainer, useUiScope } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useRef, useState } from "react";
import { WorkbenchIcon } from "../../shell/shared/icon";

interface TreeVisibilityDialogProps {
  items: TreeVisibilityItem[];
  onReset(): void;
  onClose(): void;
  returnFocus(): HTMLElement | null;
}

const VisibilityRow = ({ item, group = false }: { item: TreeVisibilityItem; group?: boolean }) => {
  const action = `${item.visible ? "Hide" : "Show"} ${item.label}`;
  return (
    <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between" }}>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", minWidth: 0 }}>
        <div
          aria-hidden
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: "calc(var(--ui-spacing) * 4)",
            height: "calc(var(--ui-spacing) * 4)",
            flexShrink: "0",
          }}
        >
          {item.icon ?? (group ? <WorkbenchIcon name="folder" size={14} /> : null)}
        </div>
        <p
          title={item.label}
          className="dashboard-label-body"
          style={{ fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {item.label}
        </p>
      </div>
      <SdkButton
        data-size="sm"
        data-variant="ghost"
        aria-label={action}
        title={action}
        onClick={item.toggle}
        style={{ flexShrink: "0" }}
      >
        <WorkbenchIcon name={item.visible ? "eye" : "eye-off"} size={14} />
      </SdkButton>
    </div>
  );
};

export const TreeVisibilityDialog = (props: TreeVisibilityDialogProps) => {
  const { items, onReset, onClose, returnFocus } = props;
  const container = useUiPortalContainer();
  const active = useUiScope()?.active ?? true;
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const filter = query.trim().toLocaleLowerCase();
  const matches = ({ label, section }: TreeVisibilityItem) =>
    label.toLocaleLowerCase().includes(filter) || section?.toLocaleLowerCase().includes(filter);
  const children = new Map<string, TreeVisibilityItem[]>();
  for (const item of items) {
    if (!item.parentKey) continue;
    const siblings = children.get(item.parentKey) ?? [];
    siblings.push(item);
    children.set(item.parentKey, siblings);
  }
  const rows = items
    .filter((item) => !item.parentKey)
    .map((item) => ({ item, children: (children.get(item.key) ?? []).filter(matches) }))
    .filter(({ item, children }) => matches(item) || children.length > 0);

  return (
    <Dialog
      open={active}
      container={container}
      onOpenChange={(open) => {
        if (!open) {
          const focus = returnFocus();
          onClose();
          requestAnimationFrame(() => focus?.focus({ preventScroll: true }));
        }
      }}
    >
      <DialogBackdrop />
      <DialogContent
        className="pstdio-search-dialog"
        aria-label="Hide/show items"
        initialFocus={() => input.current}
        finalFocus={returnFocus}
      >
        <SearchModalContent
          title="Hide/show items"
          searchPlaceholder="Search navigation items"
          searchInputRef={input}
          searchIcon={<WorkbenchIcon name="search" />}
          searchValue={query}
          onSearchChange={setQuery}
          footerEnd={
            <SdkButton data-size="sm" data-variant="ghost" onClick={onReset}>
              Reset to default
            </SdkButton>
          }
        >
          {rows.length > 0 ? (
            <ul
              className="dashboard-stack"
              style={{ gap: "var(--pstdio-space-md)", listStyle: "none", padding: "var(--pstdio-space-lg)" }}
            >
              {rows.map(({ item, children: visibleChildren }) => (
                <li key={item.key} className="dashboard-stack" style={{ gap: 0 }}>
                  <VisibilityRow item={item} group={children.has(item.key)} />
                  {visibleChildren.length > 0 ? (
                    <ul
                      aria-label={item.label}
                      className="dashboard-stack"
                      style={{ gap: 0, listStyle: "none", paddingInlineStart: "var(--pstdio-space-2xl)" }}
                    >
                      {visibleChildren.map((child) => (
                        <li key={child.key}>
                          <VisibilityRow item={child} />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" style={{ color: "var(--ui-muted-foreground)", padding: "var(--pstdio-space-lg)" }}>
              No matching navigation items
            </p>
          )}
        </SearchModalContent>
      </DialogContent>
    </Dialog>
  );
};
