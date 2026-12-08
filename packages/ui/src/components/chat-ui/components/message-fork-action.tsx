import { IconButton } from "@chakra-ui/react";
import { GitFork } from "lucide-react";
import { useState } from "react";
import { Tooltip } from "@/components/primitives/tooltip";

interface MessageForkActionProps {
  messageId: string;
  onForkMessage: (messageId: string) => void | Promise<void>;
  disabledReason?: string;
  onErrorChange: (error?: string) => void;
}

export const MessageForkAction = (props: MessageForkActionProps) => {
  const { messageId, onForkMessage, disabledReason, onErrorChange } = props;
  const [forking, setForking] = useState(false);
  const fork = async () => {
    if (disabledReason || forking) return;
    setForking(true);
    onErrorChange(undefined);
    try {
      await onForkMessage(messageId);
    } catch (error) {
      onErrorChange(error instanceof Error ? error.message : "Could not fork this conversation.");
    } finally {
      setForking(false);
    }
  };
  return (
    <Tooltip content={disabledReason ?? "Fork conversation"}>
      <IconButton
        aria-label="Fork conversation"
        aria-disabled={Boolean(disabledReason) || forking}
        title={disabledReason}
        variant="ghost"
        size="2xs"
        loading={forking}
        onClick={fork}
      >
        <GitFork size={12} />
      </IconButton>
    </Tooltip>
  );
};
