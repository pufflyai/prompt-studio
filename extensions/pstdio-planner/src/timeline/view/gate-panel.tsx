// Explain the free-form agent review and let a failed or completed run be relaunched while the gate is open.
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { isLiveSession } from "../../commands/auto-build-sessions";
import type { PlanRow } from "../contracts";
import { isDefiniteGateLaunchRefusal } from "./gate-launch-recovery";
import { Instructions } from "./instructions";
import type { PlanClient } from "./use-plan";
import "./planner-timeline.css";

export function GatePanel(props: { row: PlanRow; client: PlanClient }) {
  const { row, client } = props;
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string>();
  const [recovery, setRecovery] = useState<{
    ticketId: string;
    session?: { id: string; status: string };
    attemptId?: string;
  }>();
  const result = recovery?.ticketId === row.id ? recovery : undefined;
  const check = result && !result.session;
  const previous = result?.session && !isLiveSession(result.session) ? result.session.id : undefined;
  const reviewLabel = previous ? "Review again" : "Review gate";
  const launch = async () => {
    const attemptId = check ? result.attemptId : crypto.randomUUID();
    setLaunching(true);
    setError(undefined);
    try {
      if (check) {
        const current = await client.commands["timeline.gate.check-launch"]({ ticket: row.id, attemptId });
        if (current.status === "confirmed") setRecovery({ ticketId: row.id, session: current.session });
        if (current.status === "ready") setRecovery(undefined);
        if (current.status === "unconfirmed") setError("No review session has been confirmed yet.");
      } else {
        const session = await client.commands["timeline.gate.launch"]({
          ticket: row.id,
          after: previous,
          attemptId,
        });
        setRecovery({ ticketId: row.id, session });
      }
    } catch (reason) {
      if (!check && !isDefiniteGateLaunchRefusal(reason)) setRecovery({ ticketId: row.id, attemptId });
      setError(String(reason));
    } finally {
      setLaunching(false);
    }
  };
  return (
    <div className="pstdio-stack planner-timeline-detail planner-timeline-gate">
      <span className="planner-timeline-gate-label">AGENT GATE</span>
      <p className="planner-timeline-muted-label">
        The agent reviews dependencies and milestones, then updates the plan using these instructions.
      </p>
      <Instructions text={row.instructions} />
      {!row.done ? (
        <Button
          data-size="sm"
          data-variant="outline"
          disabled={launching}
          aria-busy={launching || undefined}
          onClick={() => void launch()}
        >
          {check ? "Check review launch" : reviewLabel}
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="planner-timeline-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
