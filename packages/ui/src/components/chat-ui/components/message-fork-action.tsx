import { Button } from "@ui-sdk/react/button";
import { GitFork, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { ActionErrorSlot } from "@/components/primitives/action-error-slot";
import { AlertMessage } from "@/components/primitives/alert";
import { Tooltip } from "@/components/primitives/tooltip";
import "./chat-message-chrome.css";

interface MessageForkActionProps {
  messageId: string;
  onForkMessage: (messageId: string) => void | Promise<void>;
  disabledReason?: string;
}

export const MessageForkAction = (props: MessageForkActionProps) => {
  const { messageId, onForkMessage, disabledReason } = props;
  const [forking, setForking] = useState(false);
  const [error, setError] = useState<string>();
  const fork = async () => {
    if (disabledReason || forking) return;
    setForking(true);
    setError(undefined);
    try {
      await onForkMessage(messageId);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not fork this conversation.");
    } finally {
      setForking(false);
    }
  };
  return (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)", position: "relative" }}>
      <Tooltip content={disabledReason ?? "Fork conversation"}>
        <Button
          aria-label="Fork conversation"
          disabled={Boolean(disabledReason)}
          focusableWhenDisabled
          title={disabledReason}
          data-variant="ghost"
          data-size="2xs"
          onClick={fork}
        >
          {forking ? (
            <LoaderCircle className="pstdio-chat-working-spinner" size={12} aria-hidden />
          ) : (
            <GitFork size={12} aria-hidden />
          )}
        </Button>
      </Tooltip>
      {error ? (
        <ActionErrorSlot edge="below">
          <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
        </ActionErrorSlot>
      ) : null}
    </div>
  );
};
