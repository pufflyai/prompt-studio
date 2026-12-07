import { Input } from "@ui-sdk/react/input";
import { type ReactNode, useRef, useState } from "react";
import type { TreeListInlineInput } from "./tree-list.types";
import "./tree-list.css";

interface TreeListInlineInputRowProps {
  input: TreeListInlineInput;
  icon?: ReactNode;
  level: number;
}

const paddingLeft = (level: number) => {
  if (level <= 0) return "var(--pstdio-space-sm)";
  return `calc(var(--pstdio-space-2xs) + ${level} * 12px)`;
};

export const TreeListInlineInputRow = (props: TreeListInlineInputRowProps) => {
  const { input, icon, level } = props;
  const [value, setValue] = useState(input.defaultValue ?? "");
  const [error, setError] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const commit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError(undefined);
    try {
      await input.onCommit(value.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create file.");
      queueMicrotask(() => inputRef.current?.focus());
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: The wrapper prevents a click in the editor from activating its tree row.
    <div
      className="pstdio-tree-inline-input"
      style={{ paddingInlineStart: paddingLeft(level) }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {icon ? <span className="pstdio-tree-inline-icon">{icon}</span> : null}
      <Input
        ref={inputRef}
        autoFocus
        data-size="sm"
        value={value}
        aria-label={input.ariaLabel}
        aria-invalid={Boolean(error) || undefined}
        placeholder={input.placeholder}
        title={error}
        onValueChange={setValue}
        onBlur={() => {
          if (!submittingRef.current) input.onCancel?.();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") {
            event.preventDefault();
            void commit();
          }
          if (event.key === "Escape" && !submittingRef.current) {
            event.preventDefault();
            input.onCancel?.();
          }
        }}
      />
    </div>
  );
};
