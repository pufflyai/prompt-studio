import { Input, InputGroup } from "@ui-sdk/react/input";
import { Search } from "lucide-react";
import type { KeyboardEventHandler, Ref } from "react";
import { Header } from "@/components/layout/header";
import "./searchable-menu.css";

interface SearchableMenuInputProps {
  inputRef?: Ref<HTMLInputElement>;
  value: string;
  placeholder: string;
  onValueChange: (value: string) => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}

export const SearchableMenuInput = (props: SearchableMenuInputProps) => {
  const { inputRef, value, placeholder, onValueChange, onKeyDown } = props;

  return (
    <Header variant="input" className="pstdio-searchable-menu-header">
      <InputGroup className="pstdio-searchable-menu-input">
        <Search size={14} aria-hidden />
        <Input
          ref={inputRef}
          data-variant="ghost"
          value={value}
          placeholder={placeholder}
          aria-label={placeholder}
          autoComplete="off"
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            // Let the owning menu navigate/select its highlighted choice. Keep
            // text editing (including IME composition) inside the search field.
            const navigate = !event.nativeEvent.isComposing && ["ArrowDown", "ArrowUp", "Enter"].includes(event.key);
            if (!navigate && event.key !== "Escape") event.stopPropagation();
          }}
        />
      </InputGroup>
    </Header>
  );
};
