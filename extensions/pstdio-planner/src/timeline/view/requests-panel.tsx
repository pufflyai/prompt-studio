// Put Planner review requests first in the overview, open requests before answered ones.
import { useRef } from "react";
import type { PlanRow } from "../contracts";
import { RequestCarousel } from "./request-carousel";
import { RequestForm, type RequestHandlers } from "./request-form";
import "./planner-timeline.css";

interface RequestsPanelProps extends RequestHandlers {
  row: Pick<PlanRow, "requests" | "requestErrors">;
  heading?: boolean;
  pendingOnly?: boolean;
}

export function RequestsPanel(props: RequestsPanelProps) {
  const { row, onAnswer, onOpenChat, heading = true, pendingOnly = false } = props;
  const panel = useRef<HTMLDivElement>(null);
  const answer: RequestHandlers["onAnswer"] = async (id, response) => {
    await onAnswer(id, response);
    requestAnimationFrame(() => panel.current?.focus());
  };
  const requests = [...row.requests].sort((a, b) => Number(a.state !== "open") - Number(b.state !== "open"));
  return (
    <div className="pstdio-stack" ref={panel} tabIndex={-1}>
      {heading ? <span className="planner-timeline-muted-label">NEEDS ATTENTION</span> : null}
      {row.requestErrors.map((error) => (
        <p key={error} role="alert" className="planner-timeline-error">
          {error}
          {
            " Restore the request and its answer from a known-good backup with help from your project maintainer, then reopen this ticket. Work stays paused until the record is readable."
          }
        </p>
      ))}
      {/* A saved outcome starts a fresh draft; other ticket refreshes preserve edits. */}
      {requests.some(({ state }) => state === "open") ? (
        <RequestCarousel
          requests={requests.filter(({ state }) => state === "open")}
          onAnswer={answer}
          onOpenChat={onOpenChat}
        />
      ) : null}
      {!pendingOnly &&
        requests
          .filter(({ state }) => state !== "open")
          .map((request) => (
            <RequestForm
              key={`${request.id}:${JSON.stringify(request.outcome)}`}
              request={request}
              onAnswer={answer}
              onOpenChat={onOpenChat}
            />
          ))}
      {(!row.requests.length || (pendingOnly && !requests.some(({ state }) => state === "open"))) &&
      !row.requestErrors.length ? (
        <span className="planner-timeline-muted-label">Nothing needs attention.</span>
      ) : null}
    </div>
  );
}
