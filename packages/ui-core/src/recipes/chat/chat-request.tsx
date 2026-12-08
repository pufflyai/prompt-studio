/** @jsxImportSource @emotion/react */
import { Button } from "@ui-sdk/react/button";
import { type ReactNode, useId } from "react";
import { Alert, Card } from "../../components/feedback";
import { row, stack } from "../../components/layout";

export interface ChatRequestAction {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ChatRequestProps {
  title: string;
  children?: ReactNode;
  actions: readonly ChatRequestAction[];
  pending?: boolean;
  error?: string;
  onRespond: (value: string) => void;
}

export function ChatRequest({ title, children, actions, pending, error, onRespond }: ChatRequestProps) {
  const titleId = useId();
  return (
    <Card aria-labelledby={titleId} css={stack}>
      <strong id={titleId}>{title}</strong>
      {children}
      {error && (
        <Alert role="alert" tone="error">
          {error}
        </Alert>
      )}
      <div css={[row, { flexWrap: "wrap" }]} aria-busy={pending}>
        {actions.map((action) => (
          <Button
            key={action.value}
            type="button"
            disabled={pending || action.disabled}
            onClick={() => onRespond(action.value)}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </Card>
  );
}
