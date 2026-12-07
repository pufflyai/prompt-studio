// Show saved block reasons and prerequisite blockers in one consistent detail section.
import type { PlanRow } from "../contracts";
import { blockReason } from "./block-reason";
import { Instructions } from "./instructions";
import "./planner-timeline.css";

export function BlockReasonPanel(props: { row: PlanRow }) {
  const { row } = props;
  const reason = blockReason(row);
  return reason ? (
    <section className="pstdio-stack planner-timeline-detail" aria-label="Blocked reason">
      <span className="planner-timeline-muted-label">Blocked reason</span>
      <div className="planner-timeline-blocked-reason">
        <Instructions text={reason} />
      </div>
    </section>
  ) : null;
}
