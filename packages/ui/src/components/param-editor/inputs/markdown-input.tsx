import { Input } from "@ui-sdk/react/input";
import { useEffect, useState } from "react";
import { LazyMarkdownEditor } from "@/components/rich-text/lazy-markdown-editor";
import { ParamEditorFieldLabel } from "../param-editor-field-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import "./text-field-editor.css";

interface MarkdownInputProps {
  id: string;
  name: string;
  description?: string;
  defaultValue: string;
  placeholder?: string;
  onChange: (id: string, value: string) => void;
  readOnly?: boolean;
  presentation?: "stacked" | "horizontal";
  size?: "xs" | "sm";
}

export const MarkdownInput = (props: MarkdownInputProps) => {
  const {
    id,
    name,
    description,
    defaultValue,
    placeholder,
    onChange,
    readOnly,
    presentation = "stacked",
    size = "sm",
  } = props;
  const [value, setValue] = useState(defaultValue);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  const commit = (next: string) => {
    setValue(next);
    onChange(id, next);
  };

  const editor = (editorValue: string) => (
    <div className="pstdio-markdown-field">
      <LazyMarkdownEditor
        defaultState={editorValue}
        isEditable={!readOnly}
        placeholder={placeholder}
        scrollable={false}
        onChange={commit}
      />
    </div>
  );
  const label = <ParamEditorFieldLabel name={name} description={description} />;

  if (presentation === "horizontal") {
    if (readOnly) {
      return (
        <div style={{ position: "relative", flex: "1", minWidth: "12.5rem" }}>
          <div className="pstdio-flex" style={{ alignItems: "center", minHeight: "2rem" }}>
            <ParamEditorReadOnlyValue preserveWhitespace>{value}</ParamEditorReadOnlyValue>
          </div>
        </div>
      );
    }

    return (
      <div style={{ position: "relative", flex: "1", minWidth: "12.5rem" }}>
        <div style={{ position: "relative", minHeight: "2rem" }}>
          {!isExpanded ? (
            <Input
              aria-label={name}
              className="nodrag"
              style={{ flex: 1, maxWidth: "12.5rem" }}
              data-size={size}
              type="text"
              placeholder={name}
              value={value}
              onClick={() => {
                setIsExpanded(true);
              }}
              onChange={(event) => commit(event.target.value)}
            />
          ) : (
            // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the expanded editor from any of its controls.
            <div
              className="pstdio-expanded-text-field"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setIsExpanded(false);
                  event.preventDefault();
                }
              }}
            >
              {editor(value)}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)", minWidth: 0, width: "100%" }}>
      {label}
      {editor(value)}
    </div>
  );
};
