import {
  DndContext,
  type DragOverEvent,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogTitle } from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Tabs, TabsList } from "@ui-sdk/react/tabs";
import { Copy, LayersPlus, Pencil, Trash2 } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { ActionIconButton } from "@/components/list-row/action-icon-button";
import { handleDialogAcceptShortcut } from "@/components/overlays/dialog-accept-shortcut";
import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import { ScopedDialogContent } from "@/components/overlays/scoped-dialog-content";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";
import "./collection-view-dialog.css";
import "./collection-view-tabs.css";
import { CollectionViewTab } from "./collection-view-tab";
import type { CollectionSavedView, CollectionViewState, CollectionViewsSource } from "./collection-view-types";

interface RenameViewDialogProps {
  title: string;
  onClose: () => void;
  onRename: (title: string) => void;
}

const RenameViewDialog = (props: RenameViewDialogProps) => {
  const { title, onClose, onRename } = props;
  const [value, setValue] = useState(title);
  const container = useUiPortalContainer();
  const scoped = useScopedOpen({
    open: true,
    onOpenChange: ({ open }: { open: boolean }) => {
      if (!open) onClose();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const nextTitle = value.trim();
    if (!nextTitle) return;
    onRename(nextTitle);
    onClose();
  };

  return (
    <Dialog container={container} open={scoped.open} onOpenChange={(open) => scoped.onOpenChange?.({ open })}>
      <DialogBackdrop />
      <ScopedDialogContent className="pstdio-collection-view-dialog" initialFocus="[data-rename-view-input]">
        <form
          onSubmit={submit}
          onKeyDownCapture={(event) => {
            const form = event.currentTarget;
            handleDialogAcceptShortcut(event, () => form.requestSubmit(), Boolean(value.trim()));
          }}
        >
          <DialogTitle>Rename view</DialogTitle>
          <Input
            data-rename-view-input=""
            aria-label="View name"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <footer>
            <SdkButton data-variant="ghost" onClick={onClose}>
              Cancel
            </SdkButton>
            <SdkButton type="submit" disabled={!value.trim()}>
              Rename
            </SdkButton>
          </footer>
        </form>
      </ScopedDialogContent>
    </Dialog>
  );
};

const nextViewTitle = (views: { title: string }[]) => {
  let index = views.length + 1;
  while (views.some((view) => view.title === `View ${index}`)) index += 1;
  return `View ${index}`;
};

export interface CollectionViewTabsProps<TSettings> {
  views: (CollectionSavedView<TSettings> & { builtIn: boolean })[];
  activeViewId: string;
  viewsSource?: CollectionViewsSource<TSettings>;
  dirty: boolean;
  busy: boolean;
  state: CollectionViewState<TSettings>;
  onActivate: (view: CollectionSavedView<TSettings>) => void;
  /** Runs a views-source call and reports its error in the bar. */
  run: (action: () => Promise<void>) => void;
  createView: (input: Parameters<CollectionViewsSource<TSettings>["onCreateView"]>[0]) => Promise<void>;
}

export const CollectionViewTabs = <TSettings,>(props: CollectionViewTabsProps<TSettings>) => {
  const { views, activeViewId, viewsSource, dirty, busy, state, onActivate, run, createView } = props;
  const tabsRef = useRef<HTMLDivElement>(null);
  const rtlDrag = useRef(false);
  const [renameTarget, setRenameTarget] = useState<CollectionSavedView<TSettings>>();
  const [draggedId, setDraggedId] = useState<string>();
  const [drop, setDrop] = useState<{ id: string; edge: "before" | "after" }>();
  const reorderable = Boolean(viewsSource?.onReorderViews && !busy && views.length > 1);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 5 } }),
  );
  const resolveDrop = (event: DragOverEvent) => {
    if (!event.over || event.active.id === event.over.id) return undefined;
    const rect = event.active.rect.current.translated;
    const targetCenter = event.over.rect.left + event.over.rect.width / 2;
    const before = rect && rect.left + rect.width / 2 < targetCenter !== rtlDrag.current;
    return { id: String(event.over.id), edge: before ? ("before" as const) : ("after" as const) };
  };
  const reorder = (id: string, targetId: string, edge: "before" | "after") => {
    if (!reorderable || id === targetId) return;
    const order = views.map((view) => view.id);
    const remaining = order.filter((viewId) => viewId !== id);
    const index = remaining.indexOf(targetId);
    if (index === -1 || !order.includes(id)) return;
    remaining.splice(index + (edge === "after" ? 1 : 0), 0, id);
    if (remaining.every((viewId, position) => viewId === order[position])) return;
    run(() => viewsSource!.onReorderViews!(remaining));
  };
  const finishDrag = () => {
    setDraggedId(undefined);
    setDrop(undefined);
  };

  // Built-in views are read-only: they can be duplicated but not renamed or deleted.
  const actionsFor = (view: CollectionSavedView<TSettings> & { builtIn: boolean }): ResourceContextAction[] =>
    viewsSource
      ? [
          ...(view.builtIn
            ? []
            : [
                {
                  key: "rename",
                  label: "Rename",
                  isDisabled: busy,
                  icon: <Pencil size={14} aria-hidden />,
                  onClick: () => setRenameTarget(view),
                },
              ]),
          {
            key: "duplicate",
            label: "Duplicate",
            icon: <Copy size={14} aria-hidden />,
            isDisabled: busy,
            onClick: () =>
              run(() =>
                createView({
                  settings: view.settings,
                  filter: view.filter,
                  sorts: view.sorts,
                  title: `${view.title} copy`,
                  copyFrom: view.builtIn ? undefined : view.id,
                }),
              ),
          },
          ...(view.builtIn
            ? []
            : [
                {
                  key: "delete",
                  label: "Delete view",
                  icon: <Trash2 size={14} aria-hidden />,
                  isDisabled: views.length === 1 || busy,
                  separatorBefore: true,
                  onClick: () => run(() => viewsSource.onDeleteView(view.id)),
                },
              ]),
        ]
      : [];

  return (
    <>
      <Tabs
        className="pstdio-collection-view-tabs"
        ref={tabsRef}
        value={activeViewId}
        onValueChange={(value) => {
          const view = views.find((entry) => entry.id === value);
          if (view) onActivate(view);
        }}
      >
        <DndContext
          sensors={sensors}
          collisionDetection={pointerWithin}
          onDragStart={({ active }) => {
            rtlDrag.current = tabsRef.current !== null && getComputedStyle(tabsRef.current).direction === "rtl";
            setDraggedId(String(active.id));
          }}
          onDragOver={(event) => setDrop(resolveDrop(event))}
          onDragMove={(event) => setDrop(resolveDrop(event))}
          onDragCancel={finishDrag}
          onDragEnd={(event) => {
            const target = resolveDrop(event);
            finishDrag();
            if (target) reorder(String(event.active.id), target.id, target.edge);
          }}
        >
          <ScrollArea>
            <ScrollAreaViewport>
              <ScrollAreaContent>
                <TabsList aria-label="Saved views" data-view-pills>
                  {views.map((view, index) => (
                    <CollectionViewTab
                      key={view.id}
                      id={view.id}
                      title={view.title}
                      actions={actionsFor(view)}
                      dirty={dirty && view.id === activeViewId}
                      reorderable={reorderable}
                      dropEdge={drop?.id === view.id ? drop.edge : undefined}
                      onMove={(direction) => {
                        const neighbor = views[index + (direction === "previous" ? -1 : 1)];
                        if (neighbor) reorder(view.id, neighbor.id, direction === "previous" ? "before" : "after");
                      }}
                    />
                  ))}
                </TabsList>
              </ScrollAreaContent>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar orientation="horizontal">
              <ScrollAreaThumb />
            </ScrollAreaScrollbar>
          </ScrollArea>
          <DragOverlay dropAnimation={null} style={{ pointerEvents: "none" }}>
            {draggedId ? (
              <div className="pstdio-collection-view-drag-preview">
                {views.find((view) => view.id === draggedId)?.title}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </Tabs>
      <ActionIconButton
        aria-label="Add view"
        tooltip="Add view"
        disabled={!viewsSource || busy}
        onClick={() => viewsSource && run(() => createView({ title: nextViewTitle(views), ...state }))}
      >
        <LayersPlus aria-hidden />
      </ActionIconButton>
      {renameTarget && viewsSource ? (
        <RenameViewDialog
          key={renameTarget.id}
          title={renameTarget.title}
          onClose={() => setRenameTarget(undefined)}
          onRename={(title) => run(() => viewsSource.onUpdateView(renameTarget.id, { title }))}
        />
      ) : null}
    </>
  );
};
