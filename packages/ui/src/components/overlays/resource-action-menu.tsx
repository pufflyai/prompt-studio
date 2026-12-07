import { createMenuController, Menu, MenuContent, MenuContextTrigger, MenuTrigger } from "@ui-sdk/react/menu";
import { type ComponentProps, type ReactElement, useRef, useState } from "react";
import { useLegacyDialogEscape } from "@/utils/legacy-dialog-escape";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import { useUiPortalContainer } from "../../utils/ui-scope";
import { useScopedOpen } from "../../utils/use-scoped-open";
import type { ResourceContextAction } from "./resource-context-menu";
import { SdkResourceMenuItems } from "./sdk-resource-menu-items";

type MenuContentProps = ComponentProps<typeof MenuContent>;

export interface ResourceActionMenuProps {
  actions: ResourceContextAction[];
  children: ReactElement;
  contentMinWidth?: string;
  contentBackground?: string;
  contentLabel?: string;
  positioning?: {
    placement?:
      | `${NonNullable<MenuContentProps["side"]>}`
      | `${NonNullable<MenuContentProps["side"]>}-${NonNullable<MenuContentProps["align"]>}`;
    gutter?: number;
  };
  closeOnSelect?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerDisabled?: boolean;
  /** Menus on draggable rows wait for a completed pointer click. */
  openOnClick?: boolean;
}

const focusMenuHelp = (event: Event | undefined, content: HTMLDivElement | null) => {
  if (!(event instanceof KeyboardEvent) || event.key !== "Tab" || !content) return false;

  const icons = [...content.querySelectorAll<HTMLElement>("[data-resource-menu-help]")];
  const active = event.target;
  const index = active instanceof HTMLElement ? icons.indexOf(active) : -1;
  const target = icons[index + (event.shiftKey ? -1 : 1)];
  if (!target) return false;

  event.preventDefault();
  target.focus();
  return true;
};

export const SharedResourceMenu = (props: ResourceActionMenuProps & { contextTrigger?: boolean }) => {
  const {
    actions,
    children,
    contentMinWidth = "17.5rem",
    contentBackground,
    contentLabel,
    positioning,
    closeOnSelect = true,
    open: controlledOpen,
    onOpenChange,
    triggerDisabled,
    openOnClick,
    contextTrigger = false,
  } = props;
  const container = useUiPortalContainer();
  const [controller] = useState(() => createMenuController());
  const [internalOpen, setInternalOpen] = useState(false);
  const pending = useRef<ResourceContextAction | undefined>(undefined);
  const trigger = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const contextOpener = useRef<HTMLElement | null>(null);
  const scope = useScopedOpen({
    open: controlledOpen ?? internalOpen,
    onOpenChange: ({ open }: { open: boolean }) => {
      if (controlledOpen === undefined) setInternalOpen(open);
      onOpenChange?.(open);
    },
  });
  useLegacyDialogEscape(Boolean(scope.open), (event) => {
    if (!content.current?.checkVisibility({ visibilityProperty: true })) return false;
    const closed = controller.close({ reason: "escape-key", event });
    if (closed) event.preventDefault();
    return closed;
  });
  const [side, align] = (positioning?.placement ?? "bottom-start").split("-") as [
    MenuContentProps["side"],
    MenuContentProps["align"],
  ];

  if (!actions.length && !contextTrigger) return children;

  return (
    <Menu
      controller={controller}
      container={container}
      open={scope.open}
      modal={contextTrigger ? false : undefined}
      onOpenChange={(open, details) => {
        if (contextTrigger && open && details.event?.target instanceof Element) {
          const owner = details.event.target.closest("[data-resource-context-trigger]");
          if (owner && owner !== trigger.current) {
            details.cancel();
            return;
          }
        }
        if (contextTrigger && open) {
          const active = trigger.current?.ownerDocument.activeElement;
          contextOpener.current = active instanceof HTMLElement && trigger.current?.contains(active) ? active : null;
        }
        if (!open && details.reason === "focus-out" && focusMenuHelp(details.event, content.current)) {
          details.cancel();
          return;
        }
        scope.onOpenChange?.({ open });
      }}
      onOpenChangeComplete={(open) => {
        if (open) return;
        const action = pending.current;
        pending.current = undefined;
        void action?.onClick?.();
      }}
    >
      {contextTrigger ? (
        <MenuContextTrigger
          render={children}
          disabled={!actions.length}
          onKeyDown={(event) => {
            if (event.defaultPrevented || !actions.length) return;
            if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
            event.preventDefault();
            event.stopPropagation();
            event.target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          }}
          data-resource-context-trigger={actions.length ? "" : undefined}
          style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" }}
          ref={(element) => {
            trigger.current = element;
          }}
        />
      ) : (
        <MenuTrigger
          render={children}
          disabled={triggerDisabled}
          onPointerDownCapture={
            openOnClick
              ? (event) => {
                  if (event.button === 0 && event.pointerType !== "touch") event.preventDefault();
                }
              : undefined
          }
        />
      )}
      <MenuContent
        ref={content}
        finalFocus={contextTrigger ? () => contextOpener.current ?? trigger.current : undefined}
        className="pstdio-resource-menu"
        side={side}
        align={align}
        sideOffset={positioning?.gutter}
        aria-label={contentLabel}
        style={{
          minInlineSize: contentMinWidth,
          backgroundColor: contentBackground === "bg" ? undefined : semanticUiColor(contentBackground),
        }}
      >
        <SdkResourceMenuItems
          actions={actions}
          closeOnSelect={closeOnSelect}
          onSelect={(action) => {
            action.onSelect?.();
            if (action.closeOnSelect ?? closeOnSelect) pending.current = action;
            else void action.onClick?.();
          }}
        />
      </MenuContent>
    </Menu>
  );
};

export const ResourceActionMenu = (props: ResourceActionMenuProps) => <SharedResourceMenu {...props} />;
