import { Button } from "@ui-sdk/react/button";
import { useRef, useState } from "react";
import type { ComposerDecision } from "./composer-decision";
import "./harness-controls.css";

interface ComposerDecisionToolbarProps {
  decision: ComposerDecision;
  disabled: boolean;
}

export const ComposerDecisionToolbar = (props: ComposerDecisionToolbarProps) => {
  const { decision, disabled } = props;
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const choose = async (actionId: string) => {
    const action = decision.actions.find((item) => item.id === actionId);
    if (inFlight.current || disabled || decision.pending || !action || action.disabled) return;
    inFlight.current = true;
    setSubmitting(true);
    try {
      await decision.onAction(actionId);
    } catch {
      // The host reports the error and retains this native decision for retry.
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };
  return (
    <section className="pstdio-composer-plan-decision" aria-label="Plan decision">
      {decision.controls}
      {decision.model ? <span className="pstdio-composer-plan-model">{decision.model}</span> : null}
      <div className="pstdio-composer-plan-actions">
        {decision.actions.map((action) => (
          <Button
            key={action.id}
            data-size="xs"
            data-variant={action.variant === "primary" ? "solid" : action.variant}
            disabled={disabled || submitting || decision.pending || action.disabled}
            onClick={() => void choose(action.id)}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </section>
  );
};
