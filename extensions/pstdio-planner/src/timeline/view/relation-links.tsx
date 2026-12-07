import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { PlannerReadError } from "../../views/planner-read-error";
import type { PlanLink } from "../contracts";
import { type PlanClient, planEvents } from "./use-plan";
import { usePlannerQuery } from "./use-planner-query";
import "./planner-timeline.css";

export function Links(props: { title: string; links: PlanLink[]; onSelect: (id: string) => void }) {
  const { title, links, onSelect } = props;
  if (!links.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
      <span className="planner-timeline-muted-label">{title}</span>
      <div style={{ display: "flex", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
        {links.map((link) => (
          <Button key={link.id} data-size="2xs" data-variant="outline" onClick={() => onSelect(link.id)}>
            {link.done ? "✓ " : ""}
            {link.shorthand}
          </Button>
        ))}
      </div>
    </div>
  );
}
export function RelationshipWindow(props: {
  client: PlanClient;
  ticketId: string;
  direction: "dependsOn" | "blocks";
  onSelect: (id: string) => void;
}) {
  const { client, ticketId, direction, onSelect } = props;
  const [offset, setOffset] = useState(0);
  const { value, error, retry } = usePlannerQuery(
    client,
    client.commands["timeline.relations.read"].query({ ticketId, direction, offset }, { events: planEvents }),
  );
  if (!value) return <PlannerReadError error={error} retry={retry} />;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
      <PlannerReadError error={error} retry={retry} />
      <Links title={direction === "dependsOn" ? "Depends on" : "Holding up"} links={value.links} onSelect={onSelect} />
      {value.total > 25 || offset > 0 ? (
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-lg)" }}>
          <Button
            data-size="xs"
            data-variant="outline"
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - 25))}
          >
            Previous
          </Button>
          <span className="planner-timeline-label">
            {offset + 1}–{Math.min(offset + 25, value.total)} of {value.total}
          </span>
          <Button
            data-size="xs"
            data-variant="outline"
            disabled={!value.hasNext}
            onClick={() => setOffset(offset + 25)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}
