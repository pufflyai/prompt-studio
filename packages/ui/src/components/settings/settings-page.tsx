import { Button } from "@ui-sdk/react/button";
import { LoaderCircle, RotateCcw, Save } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ActionErrorSlot } from "../primitives/action-error-slot";
import { AlertMessage } from "../primitives/alert";
import { ScrollArea } from "../primitives/scroll-area";
import "./settings-page.css";

export interface SettingsChanges {
  dirty: boolean;
  saving?: boolean;
  disabled?: boolean;
  onSave: () => void | Promise<void>;
  onReset: () => void | Promise<void>;
}
export interface SettingsPageProps {
  title: string;
  icon?: ReactNode;
  changes?: SettingsChanges;
  description?: ReactNode;
  headerActions?: ReactNode;
  /** Views own scrolling in fill mode; full-width also expands the page header. */
  contentLayout?: "fill" | "full-width";
  children: ReactNode;
}
export const SettingsActions = (props: SettingsChanges) => {
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const run = async (action: () => void | Promise<void>) => {
    setError(undefined);
    setPending(true);
    try {
      await action();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(false);
    }
  };
  if (!props.dirty) return null;
  return (
    <div
      className="pstdio-stack"
      style={{ position: "relative", gap: "var(--pstdio-space-md)", alignItems: "end", minWidth: 0, maxWidth: "100%" }}
    >
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", flexShrink: "0" }}>
        <Button
          data-size="sm"
          data-variant="ghost"
          disabled={!props.dirty || props.saving || pending}
          onClick={() => void run(props.onReset)}
        >
          <RotateCcw aria-hidden />
          Reset
        </Button>
        <Button
          data-size="sm"
          data-variant="solid"
          aria-busy={props.saving || pending || undefined}
          disabled={!props.dirty || props.disabled || props.saving || pending}
          onClick={() => void run(props.onSave)}
        >
          {props.saving || pending ? (
            <LoaderCircle className="pstdio-settings-spinner" aria-hidden />
          ) : (
            <Save aria-hidden />
          )}
          Save
        </Button>
      </div>
      {error ? (
        <ActionErrorSlot edge="below">
          <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
        </ActionErrorSlot>
      ) : null}
    </div>
  );
};
export const SettingsPage = (props: SettingsPageProps) => (
  <div className="pstdio-stack" style={{ height: "100%", minHeight: 0, gap: 0, minWidth: 0, width: "100%" }}>
    <header className="pstdio-settings-header" data-full-width={props.contentLayout === "full-width" || undefined}>
      <div
        className="pstdio-row"
        style={{
          justifyContent: "space-between",
          gap: "var(--pstdio-space-lg)",
          minHeight: "calc(var(--ui-spacing) * 8)",
          minWidth: 0,
        }}
      >
        <h1 className="pstdio-settings-heading">
          {props.icon}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{props.title}</span>
        </h1>
        <div
          className="pstdio-row"
          style={{ gap: "var(--pstdio-space-lg)", flexShrink: "0", minWidth: 0, maxWidth: "100%" }}
        >
          {props.changes ? <SettingsActions {...props.changes} /> : null}
          {props.headerActions}
        </div>
      </div>
      {props.description}
    </header>
    {props.contentLayout ? (
      <div className="pstdio-stack" style={{ flex: "1", minHeight: 0, minWidth: 0, gap: 0, overflow: "hidden" }}>
        {props.children}
      </div>
    ) : (
      <ScrollArea contentProps={{ style: { minHeight: "100%" } }} style={{ flex: 1, minHeight: 0 }}>
        <div className="pstdio-settings-body">{props.children}</div>
      </ScrollArea>
    )}
  </div>
);
