/** @jsxImportSource @emotion/react */
import { ChatRequest } from "@pstdio/ui-core/components";
import { ParameterField } from "@pstdio/ui-core/parameter-form";
import { useState } from "react";

export const ChatPreviewRequest = ({
  kind,
  onResolve,
}: {
  kind: "approval" | "question";
  onResolve: (text: string) => void;
}) => {
  const [target, setTarget] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const question = kind === "question";
  return (
    <div css={{ padding: "var(--pstdio-space-xs) var(--pstdio-space-md)" }}>
      <ChatRequest
        title={question ? "Which release notes should I update?" : "Publish the release notes?"}
        pending={pending}
        error={error}
        actions={
          question
            ? [
                { value: "answer", label: "Submit answer", disabled: !target },
                { value: "skip", label: "Skip" },
              ]
            : [
                { value: "approve", label: "Approve" },
                { value: "decline", label: "Decline" },
              ]
        }
        onRespond={async (value) => {
          setPending(true);
          await new Promise((resolve) => setTimeout(resolve, 450));
          setPending(false);
          if (question && value === "answer" && target === "Internal" && !error) {
            setError("Could not save your answer. Try again.");
            return;
          }
          if (question) {
            onResolve(
              value === "skip" ? "Question skipped." : `I’ll update the ${target?.toLowerCase()} release notes.`,
            );
            return;
          }
          onResolve(value === "approve" ? "Approved for publication." : "Publication declined.");
        }}
      >
        {question && (
          <ParameterField
            field={{
              id: "target",
              kind: "select",
              label: "Release notes",
              options: [
                { value: "Public", label: "Public" },
                { value: "Internal", label: "Internal" },
              ],
            }}
            disabled={pending}
            value={target}
            onChange={(value) => {
              setTarget(typeof value === "string" ? value : undefined);
              setError(undefined);
            }}
          />
        )}
      </ChatRequest>
    </div>
  );
};
