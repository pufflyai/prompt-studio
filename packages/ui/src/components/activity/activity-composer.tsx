import { Button } from "@ui-sdk/react/button";
import { ArrowUp, Paperclip } from "lucide-react";
import { type ComponentProps, type FormEvent, type ReactNode, useState } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import { SendButton } from "../chat-ui/components/send-button";
import type { ActivityActor } from "./activity.types";
import { ActivityAvatar } from "./activity-avatar";
import { ActivityRichInput } from "./activity-rich-input";
import "./activity.css";

export interface ActivityComposerProps extends Omit<ComponentProps<"form">, "onChange" | "onSubmit"> {
  actor?: ActivityActor;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  variant?: "standalone" | "inline" | "compact";
  minRows?: number;
  attachLabel?: string;
  submitLabel?: string;
  actions?: ReactNode;
  attachmentList?: ReactNode;
  hasAttachments?: boolean;
  disabled?: boolean;
  onAttach?: () => void;
  onChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
}

export const ActivityComposer = (props: ActivityComposerProps) => {
  const {
    actor,
    autoFocus = false,
    value,
    defaultValue = "",
    placeholder = "Leave a comment...",
    variant = "standalone",
    minRows = variant === "standalone" ? 3 : 1,
    attachLabel = "Attach file",
    submitLabel = "Submit comment",
    actions,
    attachmentList,
    hasAttachments = false,
    disabled = false,
    onAttach,
    onChange,
    onSubmit,
    className,
    ...rootProps
  } = props;
  const [internalValue, setInternalValue] = useState(defaultValue);
  const currentValue = value ?? internalValue;
  const canSubmit = !disabled && (currentValue.trim().length > 0 || hasAttachments);

  const handleChange = (nextValue: string) => {
    if (value === undefined) {
      setInternalValue(nextValue);
    }

    onChange?.(nextValue);
  };

  const submit = (text: string) => {
    if (disabled || !(text.trim() || hasAttachments)) return;

    onSubmit?.(text.trim());

    if (value === undefined) {
      setInternalValue("");
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit(currentValue);
  };

  // Enter submits the editor's own Markdown, so a draft that has not caught up yet is never sent stale.
  const handleEnter = (markdown: string) => {
    if (markdown !== currentValue) handleChange(markdown);
    submit(markdown);
  };

  const editor = (
    <div className="pstdio-activity-composer-input" style={{ minHeight: `${minRows}lh` }}>
      <ActivityRichInput
        value={currentValue}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={placeholder}
        onChange={handleChange}
        onSubmit={handleEnter}
      />
    </div>
  );
  const attach = (
    <Button
      type="button"
      data-size="xs"
      data-variant="ghost"
      aria-label={attachLabel}
      onClick={onAttach}
      disabled={disabled}
    >
      <Paperclip size={14} aria-hidden />
    </Button>
  );
  return (
    <form
      {...rootProps}
      className={["pstdio-activity-composer", className].filter(Boolean).join(" ")}
      data-variant={variant}
      onSubmit={handleSubmit}
    >
      {variant === "compact" ? (
        <>
          {attachmentList}
          <div className="pstdio-activity-composer-row">
            {actor ? <ActivityAvatar actor={actor} /> : null}
            {editor}
            <div className="pstdio-activity-composer-actions">
              {actions}
              {onAttach ? attach : null}
              <SendButton type="submit" title={submitLabel} canInterrupt={false} disabled={!canSubmit} />
            </div>
          </div>
        </>
      ) : (
        <div className="pstdio-activity-composer-row">
          {actor ? <ActivityAvatar actor={actor} /> : null}
          <div className="pstdio-activity-composer-main">
            {editor}
            <div className="pstdio-activity-composer-actions">
              {actions}
              <div className="pstdio-activity-composer-spacer" aria-hidden />
              <Tooltip content={attachLabel}>{attach}</Tooltip>
              <Tooltip content={submitLabel}>
                <Button
                  data-size="xs"
                  data-variant="outline"
                  aria-label={submitLabel}
                  type="submit"
                  disabled={!canSubmit}
                >
                  <ArrowUp size={14} aria-hidden />
                </Button>
              </Tooltip>
            </div>
          </div>
        </div>
      )}
    </form>
  );
};
