import { isComposing } from "@ui-sdk/core";
import { Input } from "@ui-sdk/react/input";
import { Search, X } from "lucide-react";
import { type FocusEventHandler, type KeyboardEventHandler, type RefObject, useRef } from "react";
import { IconButton } from "./icon-button";

export interface SearchFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "search" | "text";
  className?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  onBlur?: FocusEventHandler<HTMLElement>;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  onClose?: () => void;
  resultLabel?: string;
}

export const SearchField = ({
  label,
  value,
  onChange,
  placeholder = label,
  type = "search",
  className,
  inputRef,
  onBlur,
  onKeyDown,
  onClose,
  resultLabel,
}: SearchFieldProps) => {
  const localRef = useRef<HTMLInputElement>(null);
  const field = inputRef ?? localRef;
  const clear = () => {
    if (onClose) {
      onClose();
      return;
    }
    onChange("");
    field.current?.focus();
  };

  return (
    <search className={className ? `pstdio-search-field ${className}` : "pstdio-search-field"} onBlur={onBlur}>
      <Search aria-hidden="true" data-pstdio-icon="base" />
      <Input
        ref={field}
        type={type}
        aria-label={label}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (
            event.defaultPrevented ||
            event.key !== "Escape" ||
            (!value && !onClose) ||
            isComposing(event.nativeEvent)
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          clear();
        }}
      />
      {value && resultLabel && <span>{resultLabel}</span>}
      {(value || onClose) && (
        <IconButton
          className="pstdio-search-field-action"
          aria-label={onClose ? "Close search" : "Clear search"}
          onClick={clear}
        >
          <X aria-hidden="true" />
        </IconButton>
      )}
    </search>
  );
};
