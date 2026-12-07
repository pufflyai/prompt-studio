import { Button } from "@ui-sdk/react/button";
import type { CommandOptionState } from "./command-option-resolver";

interface CommandOptionStatusProps {
  state?: CommandOptionState;
  onRetry: () => void;
}
export const CommandOptionStatus = (props: CommandOptionStatusProps) => {
  const { state, onRetry } = props;
  if (state?.status === "ready")
    return state.options.length === 0 ? (
      <p
        style={{
          paddingInline: "var(--pstdio-space-sm)",
          fontSize: "var(--pstdio-font-caption)",
          color: "var(--ui-muted-foreground)",
        }}
      >
        No options available.
      </p>
    ) : null;
  return (
    <div
      className="pstdio-row"
      style={{
        paddingInline: "var(--pstdio-space-lg)",
        paddingBlock: "var(--pstdio-space-md)",
        gap: "var(--pstdio-space-lg)",
      }}
    >
      <p
        role="status"
        style={{
          fontSize: "var(--pstdio-font-caption)",
          color: state?.status === "error" ? "var(--pstdio-fg-error)" : "var(--ui-muted-foreground)",
        }}
      >
        {state?.error ?? "Loading options…"}
      </p>
      {state?.status === "error" ? (
        <Button data-size="xs" data-variant="outline" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
};
