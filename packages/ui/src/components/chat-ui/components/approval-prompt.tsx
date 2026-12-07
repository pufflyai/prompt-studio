import { Button } from "@ui-sdk/react/button";
import { ShieldCheck, ShieldX } from "lucide-react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import "./chat-tool-blocks.css";

interface ApprovalPromptProps {
  toolName: string;
  toolInput?: unknown;
  onApprove: () => void;
  onDeny: () => void;
}

const formatToolInput = (input: unknown) => {
  if (input == null) return null;

  const text = typeof input === "string" ? input : JSON.stringify(input, null, 2);
  if (text.length === 0) return null;

  const truncated = text.length > 200 ? `${text.slice(0, 200)}...` : text;
  return truncated;
};

export const ApprovalPrompt = (props: ApprovalPromptProps) => {
  const { toolName, toolInput, onApprove, onDeny } = props;
  const formattedInput = formatToolInput(toolInput);

  return (
    <div className="pstdio-chat-approval">
      <div className="pstdio-flex" style={{ flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
        <p className="pstdio-chat-approval-label">
          Allow <code>{toolName}</code>?
        </p>

        {formattedInput ? (
          <ScrollArea style={{ maxHeight: "6rem" }}>
            <code className="pstdio-chat-approval-preview">{formattedInput}</code>
          </ScrollArea>
        ) : null}

        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)", justifyContent: "flex-end" }}>
          <Button data-size="xs" data-variant="outline" onClick={onDeny}>
            <ShieldX size={14} />
            Deny
          </Button>
          <Button data-size="xs" data-variant="solid" onClick={onApprove}>
            <ShieldCheck size={14} />
            Allow
          </Button>
        </div>
      </div>
    </div>
  );
};
