import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { X } from "lucide-react";
import { createElement, useId, useState } from "react";
import { ListRow } from "@/components/list-row/list-row";
import { getIconComponent } from "@/components/primitives/icon-options";
import { Tooltip } from "@/components/primitives/tooltip";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import "./harness-controls.css";

interface HarnessAction {
  id: string;
  label: string;
  icon?: string;
  argument?: { label: string; value?: string };
}
interface HarnessMode {
  id: string;
  label: string;
  description: string;
  state: string;
  indicator?: { label: string; tone: "neutral" | "info" | "success" | "warning" | "error" };
  tagText?: string;
  closeActionId?: string;
  confirmation?: { id: string; title: string; actionId: string; cancelLabel?: string };
  actions: HarnessAction[];
}
interface LocalTag {
  label: string;
  description: string;
  onClose: () => void;
  closeLabel?: string;
}
export interface HarnessControlsProps {
  modes: HarnessMode[];
  draftTag?: LocalTag;
  sentTag?: LocalTag;
  pending?: boolean;
  unavailable?: boolean;
  onRequestConfirmation?: (modeId: string) => void;
  onAction: (modeId: string, actionId: string, argument?: string, modeSnapshot?: HarnessMode) => Promise<void>;
}

const LocalModeTag = (props: { tag: LocalTag }) => {
  const { tag } = props;
  const { popover, contentRef } = useScopedPopover();
  return (
    <Popover {...popover}>
      <div className="pstdio-composer-harness-tag">
        <Tooltip content={tag.description} closeDelay={150}>
          <PopoverTrigger
            render={
              <Button aria-label={tag.description} data-size="2xs" data-variant="ghost">
                {tag.label}
              </Button>
            }
          />
        </Tooltip>
        <Button
          aria-label={tag.closeLabel ?? `Remove ${tag.label}`}
          data-size="2xs"
          data-variant="ghost"
          data-icon-button=""
          onClick={tag.onClose}
        >
          <X size={12} aria-hidden />
        </Button>
      </div>
      <PopoverContent ref={contentRef} className="pstdio-composer-harness-details" side="top" align="start">
        <p>{tag.description}</p>
      </PopoverContent>
    </Popover>
  );
};

const NativeModeTag = (props: {
  mode: HarnessMode;
  pending?: boolean;
  unavailable?: boolean;
  onRequestConfirmation?: HarnessControlsProps["onRequestConfirmation"];
  onAction: HarnessControlsProps["onAction"];
}) => {
  const { mode, pending, unavailable, onRequestConfirmation, onAction } = props;
  const { popover, contentRef } = useScopedPopover();
  const argumentId = useId();
  const [editing, setEditing] = useState<{ action: HarnessAction; mode: HarnessMode } | null>(null);
  const [argument, setArgument] = useState("");
  const closeAction = mode.actions.find((action) => action.id === mode.closeActionId && !action.argument);
  const invoke = async (action: HarnessAction, value?: string, modeSnapshot = mode) => {
    try {
      await onAction(mode.id, action.id, value, modeSnapshot);
      setEditing(null);
      popover.onOpenChange(false);
      return true;
    } catch {
      /* The conversation owns operation errors. Keep the native tag until readback. */
      return false;
    }
  };
  let status = mode.state;
  if (pending) status = `Checking · Last confirmed: ${mode.state}`;
  if (unavailable) status = `Status unavailable · Last confirmed: ${mode.state}`;
  return (
    <Popover
      {...popover}
      onOpenChange={(open) => {
        setEditing(null);
        popover.onOpenChange(open);
      }}
    >
      <div className="pstdio-composer-harness-tag">
        {mode.indicator ? (
          <span
            className="pstdio-composer-harness-indicator"
            role="img"
            aria-label={unavailable ? "Status unavailable" : mode.indicator.label}
            data-status-dot=""
            data-tone={unavailable ? "neutral" : mode.indicator.tone}
          />
        ) : null}
        <Tooltip content={`${mode.label}: ${mode.description} · ${status}`} closeDelay={150}>
          <PopoverTrigger
            render={
              <Button aria-label={`${mode.label} details`} data-size="2xs" data-variant="ghost">
                {mode.label}
              </Button>
            }
          />
        </Tooltip>
        {closeAction ? (
          <Button
            aria-label={closeAction.label}
            disabled={pending || unavailable}
            data-size="2xs"
            data-variant="ghost"
            data-icon-button=""
            onClick={() => void invoke(closeAction)}
          >
            <X size={12} aria-hidden />
          </Button>
        ) : null}
      </div>
      <PopoverContent
        ref={contentRef}
        className="pstdio-composer-harness-details"
        side="top"
        align="start"
        aria-label={`${mode.label} details`}
      >
        <div className="pstdio-composer-harness-summary">
          <p style={{ fontWeight: 500 }}>{mode.label}</p>
          <p>{mode.description}</p>
          <p className="pstdio-composer-harness-status">{status}</p>
          {editing?.action.argument ? (
            <div className="pstdio-composer-harness-summary">
              <label htmlFor={argumentId}>{editing.action.argument.label}</label>
              <Input
                id={argumentId}
                autoFocus
                data-size="sm"
                value={argument}
                onChange={(event) => setArgument(event.target.value)}
              />
              <div className="pstdio-row">
                <Button data-size="xs" data-variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button
                  data-size="xs"
                  data-variant="ghost"
                  disabled={pending || unavailable || !argument.trim()}
                  onClick={() => void invoke(editing.action, argument, editing.mode)}
                >
                  Apply
                </Button>
              </div>
            </div>
          ) : null}
        </div>
        {!editing
          ? mode.actions.map((action) => (
              <ListRow
                key={action.id}
                role="button"
                variant="full-width"
                label={action.label}
                icon={action.icon ? createElement(getIconComponent(action.icon)) : undefined}
                disabled={
                  pending || unavailable || (action.id === mode.confirmation?.actionId && !onRequestConfirmation)
                }
                onActivate={() => {
                  if (action.id === mode.confirmation?.actionId) {
                    popover.onOpenChange(false);
                    onRequestConfirmation?.(mode.id);
                  } else if (action.argument) {
                    setArgument(action.argument.value ?? "");
                    setEditing({ action, mode });
                  } else void invoke(action);
                }}
              />
            ))
          : null}
      </PopoverContent>
    </Popover>
  );
};

export const HarnessControls = (props: HarnessControlsProps) => {
  const { modes, draftTag, sentTag, pending, unavailable, onRequestConfirmation, onAction } = props;
  return (
    <section
      className="pstdio-row"
      style={{ gap: "var(--pstdio-space-2xs)", minWidth: 0 }}
      aria-label="Harness controls"
    >
      {modes.map((mode) => (
        <NativeModeTag
          key={mode.id}
          mode={mode}
          pending={pending}
          unavailable={unavailable}
          onRequestConfirmation={onRequestConfirmation}
          onAction={onAction}
        />
      ))}
      {draftTag ? <LocalModeTag tag={draftTag} /> : null}
      {sentTag ? <LocalModeTag tag={sentTag} /> : null}
    </section>
  );
};
