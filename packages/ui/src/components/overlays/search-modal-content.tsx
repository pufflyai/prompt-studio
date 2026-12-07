import { Button } from "@ui-sdk/react/button";
import { DialogClose } from "@ui-sdk/react/dialog";
import { Input, InputGroup } from "@ui-sdk/react/input";
import { X } from "lucide-react";
import "./search-modal-content.css";
import type { KeyboardEventHandler, ReactNode, Ref } from "react";
import { ScrollArea, type ScrollAreaProps } from "@/components/primitives/scroll-area";

export interface SearchModalContentProps {
  children: ReactNode;
  searchValue: string;
  searchPlaceholder: string;
  searchAriaLabel?: string;
  searchIcon?: ReactNode;
  searchInputRef?: Ref<HTMLInputElement>;
  searchAutoFocus?: boolean;
  showSearch?: boolean;
  title?: string;
  showCloseButton?: boolean;
  closeButtonLabel?: string;
  onClose?: () => void;
  bodyBefore?: ReactNode;
  footerStart?: ReactNode;
  footerEnd?: ReactNode;
  scrollAreaProps?: Omit<ScrollAreaProps, "children">;
  onSearchChange: (value: string) => void;
  onSearchKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}

const hasContent = (value: ReactNode) => value !== undefined && value !== null;

const footerJustifyContent = (hasFooterStart: boolean, hasFooterEnd: boolean) => {
  if (hasFooterStart && hasFooterEnd) return "space-between";
  if (hasFooterEnd) return "flex-end";
  return "flex-start";
};

export const SearchModalContent = (props: SearchModalContentProps) => {
  const {
    children,
    searchValue,
    searchPlaceholder,
    searchAriaLabel = searchPlaceholder,
    searchIcon,
    searchInputRef,
    searchAutoFocus,
    showSearch = true,
    title,
    showCloseButton = false,
    closeButtonLabel = "Close",
    onClose,
    bodyBefore,
    footerStart,
    footerEnd,
    scrollAreaProps,
    onSearchChange,
    onSearchKeyDown,
  } = props;
  const hasFooterStart = hasContent(footerStart);
  const hasFooterEnd = hasContent(footerEnd);
  const { style, showHorizontalScrollbar = false, ...restScrollAreaProps } = scrollAreaProps ?? {};

  const closeButton = (
    <Button aria-label={closeButtonLabel} data-variant="ghost" data-size="sm" onClick={onClose}>
      <X aria-hidden size={14} />
    </Button>
  );

  return (
    <>
      {(title || showSearch || showCloseButton) && (
        <header className="pstdio-search-header search-modal-header">
          {title && <h2 className={showSearch ? "search-modal-title-hidden" : undefined}>{title}</h2>}
          {showSearch && (
            <InputGroup className="search-modal-input">
              {searchIcon}
              <Input
                ref={searchInputRef}
                value={searchValue}
                placeholder={searchPlaceholder}
                aria-label={searchAriaLabel}
                autoComplete="off"
                autoFocus={searchAutoFocus}
                data-variant="ghost"
                onChange={(event) => onSearchChange(event.target.value)}
                onKeyDown={onSearchKeyDown}
              />
            </InputGroup>
          )}
          {showCloseButton &&
            (onClose ? closeButton : <DialogClose aria-label={closeButtonLabel} render={closeButton} />)}
        </header>
      )}
      <div className="search-modal-body">
        {bodyBefore}
        <ScrollArea
          showHorizontalScrollbar={showHorizontalScrollbar}
          {...restScrollAreaProps}
          style={
            typeof style === "function"
              ? (state) => ({ maxHeight: "24rem", ...style(state) })
              : { maxHeight: "24rem", ...style }
          }
        >
          {children}
        </ScrollArea>
      </div>
      {hasFooterStart || hasFooterEnd ? (
        <footer
          className="pstdio-search-footer search-modal-footer"
          style={{ justifyContent: footerJustifyContent(hasFooterStart, hasFooterEnd) }}
        >
          {hasFooterStart ? <div style={{ minWidth: 0 }}>{footerStart}</div> : null}
          {hasFooterEnd ? <div style={{ flexShrink: 0 }}>{footerEnd}</div> : null}
        </footer>
      ) : null}
    </>
  );
};
