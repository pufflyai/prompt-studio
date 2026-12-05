/** @jsxImportSource @emotion/react */

import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { Copy, LayersPlus, Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { IconButton } from "../../components/icon-button";
import { row, stack } from "../../components/layout";
import { TreeRowMenu } from "../../components/tree-row-menu";
import { TruncatedLabel } from "../../components/truncated-label";

import { useTabReorder } from "./use-tab-reorder";

export type ViewTab = { id: string; title: string; icon?: ReactNode };
type DropEdge = "before" | "after";

interface EditableViewTabsProps {
  views: readonly ViewTab[];
  active: ViewTab;
  dirty: boolean;
  onAdd: () => void;
  onRename: (id: string, title: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, target: string, edge: DropEdge) => void;
}

const viewBar = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--ui-spacing)",
  minInlineSize: 0,
});

const viewTab = css({
  position: "relative",
  touchAction: "pan-y",
  userSelect: "none",
  maxInlineSize: "var(--pstdio-tab-max-width)",
  "&&": {
    borderRadius: "var(--pstdio-radius-pill)",
    border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
    "&[data-selected]": {
      borderColor: "var(--ui-primary)",
      color: "var(--ui-primary-foreground)",
      backgroundColor: "var(--ui-primary)",
    },
  },
  "& > svg": { flexShrink: 0 },
  "&[data-dragged]": { opacity: 0.6 },
  "&[data-drop-edge]::after": {
    content: '""',
    position: "absolute",
    insetBlock: "var(--pstdio-space-2xs)",
    inlineSize: "var(--pstdio-indicator-size)",
    backgroundColor: "var(--ui-ring)",
    pointerEvents: "none",
  },
  '&[data-drop-edge="before"]::after': { insetInlineStart: 0 },
  '&[data-drop-edge="after"]::after': { insetInlineEnd: 0 },
});

const unsaved = css({
  flexShrink: 0,
  inlineSize: "var(--pstdio-space-sm)",
  blockSize: "var(--pstdio-space-sm)",
  borderRadius: "var(--pstdio-radius-full)",
  backgroundColor: "var(--pstdio-fg-warning)",
});

interface RenameViewProps {
  view: ViewTab;
  onDismiss: () => void;
  onRename: (id: string, title: string) => void;
  returnFocus: () => HTMLButtonElement | null;
}

const RenameView = ({ view, onDismiss, onRename, returnFocus }: RenameViewProps) => {
  const [value, setValue] = useState(view.title);
  const field = useRef<HTMLInputElement>(null);
  const title = value.trim();
  return (
    <Dialog open onOpenChange={(open) => !open && onDismiss()}>
      <DialogContent initialFocus={() => field.current} finalFocus={returnFocus}>
        <form
          css={stack}
          onSubmit={(event) => {
            event.preventDefault();
            if (!title) return;
            onRename(view.id, title);
            onDismiss();
          }}
        >
          <DialogTitle>Rename view</DialogTitle>
          <Field>
            <FieldLabel>View name</FieldLabel>
            <Input ref={field} value={value} onChange={(event) => setValue(event.currentTarget.value)} />
          </Field>
          <div css={[row, { justifyContent: "flex-end" }]}>
            <DialogClose className="pstdio-action-compact">Cancel</DialogClose>
            <Button type="submit" data-variant="solid" className="pstdio-action-compact" disabled={!title}>
              Rename
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const EditableViewTabs = (props: EditableViewTabsProps) => {
  const { views, active, dirty, onAdd, onRename, onDuplicate, onDelete, onMove } = props;
  const [rename, setRename] = useState<ViewTab>();
  const reorderable = views.length > 1;
  const reorder = useTabReorder({ tabs: views, onMove });

  return (
    <div css={viewBar}>
      <TabsList
        {...reorder.listProps}
        aria-label="Saved views"
        data-size="sm"
        data-view-pills
        css={{ minInlineSize: 0 }}
      >
        {views.map((view, index) => (
          <TreeRowMenu
            key={view.id}
            render={
              <TabsTab
                value={view.id}
                css={viewTab}
                {...reorder.tabProps(view.id, index)}
                {...reorder.indicator(view.id, index)}
                aria-description={view.id === active.id && dirty ? "Unsaved view changes" : undefined}
                aria-keyshortcuts={
                  reorderable ? "Shift+F10 ContextMenu Alt+ArrowLeft Alt+ArrowRight" : "Shift+F10 ContextMenu"
                }
              />
            }
            actions={[
              { label: "Rename", icon: Pencil, run: () => setRename(view) },
              { label: "Duplicate", icon: Copy, run: () => onDuplicate(view.id) },
              {
                label: "Delete view",
                icon: Trash2,
                destructive: true,
                disabled: !reorderable,
                run: () => onDelete(view.id),
              },
            ]}
          >
            {(trigger) => (
              <TruncatedLabel
                render={trigger}
                label={view.title}
                start={view.icon}
                end={
                  view.id === active.id &&
                  dirty && <span css={unsaved} title="Unsaved view changes" aria-hidden="true" />
                }
              />
            )}
          </TreeRowMenu>
        ))}
      </TabsList>
      <IconButton className="pstdio-action-quiet" aria-label="Add view" onClick={onAdd}>
        <LayersPlus aria-hidden="true" />
      </IconButton>
      <span role="status" data-slot="visually-hidden">
        {reorder.announcement}
      </span>
      {rename && (
        <RenameView
          view={rename}
          onDismiss={() => setRename(undefined)}
          onRename={onRename}
          returnFocus={() => reorder.triggers.current.get(rename.id) ?? null}
        />
      )}
    </div>
  );
};
