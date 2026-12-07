// Show the selected ticket's place in the ticket tree, its requests, blockers, and dependencies.
import type { NavigationTarget } from "@pstdio/sdk/extensions";
import { ScrollArea } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { X } from "lucide-react";
import type { Plan, PlanRow } from "../contracts";
import { BlockReasonPanel } from "./block-reason-panel";
import { GatePanel } from "./gate-panel";
import { InstructionLinks } from "./instruction-navigation";
import { Links, RelationshipWindow } from "./relation-links";
import { TicketRequestWindow } from "./request-window";
import { RequestsPanel } from "./requests-panel";
import { ReviewStatusIcon, StatusIcon } from "./status-icon";
import type { PlanClient } from "./use-plan";
import "./planner-timeline.css";

interface DetailsProps {
  row: PlanRow;
  plan: Plan;
  client: PlanClient;
  onOpen: (target: NavigationTarget) => void;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function Details(props: DetailsProps) {
  const { row, plan, client, onOpen, onSelect, onClose } = props;
  return (
    <aside className="planner-ticket-details">
      <ScrollArea style={{ height: "100%", minHeight: 0 }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            padding: "var(--pstdio-space-xl)",
            gap: "var(--pstdio-space-xl)",
          }}
        >
          <div style={{ display: "flex", alignItems: "start", gap: "var(--pstdio-space-lg)" }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "var(--pstdio-space-md)",
                flex: "1",
                minWidth: 0,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
                <StatusIcon row={row} />
                <ReviewStatusIcon row={row} />
                <p className="planner-timeline-muted-label">
                  {[...row.ancestors, row].map(({ shorthand }) => shorthand).join("/")}
                </p>
              </div>
              <h2 className="planner-ticket-details-heading">{row.title}</h2>
            </div>
            <Button data-size="sm" data-variant="ghost" aria-label="Close details" onClick={onClose}>
              <X aria-hidden="true" />
            </Button>
          </div>
          <InstructionLinks row={row} plan={plan} onOpen={onOpen}>
            <BlockReasonPanel row={row} />
          </InstructionLinks>
          {row.gate ? <GatePanel row={row} client={client} /> : null}
          <InstructionLinks row={row} plan={plan} onOpen={onOpen}>
            {row.relationsPaged ? (
              <TicketRequestWindow client={client} ticketId={row.id} />
            ) : (
              <RequestsPanel
                row={row}
                onAnswer={(requestId, response) => client.commands.review({ requestId, response })}
                onOpenChat={(requestId) => client.commands["review-requests.open"]({ requestId })}
              />
            )}
          </InstructionLinks>
          {row.laterDependencies.length ? (
            <p className="planner-timeline-label planner-ticket-details-warning">
              Placed before {row.laterDependencies.map(({ shorthand }) => shorthand).join(", ")}, which it depends on.
            </p>
          ) : null}
          {row.relationsPaged ? (
            <>
              <RelationshipWindow client={client} ticketId={row.id} direction="dependsOn" onSelect={onSelect} />
              <RelationshipWindow client={client} ticketId={row.id} direction="blocks" onSelect={onSelect} />
            </>
          ) : (
            <>
              <Links title="Depends on" links={row.dependsOn} onSelect={onSelect} />
              <Links title="Holding up" links={row.blocks} onSelect={onSelect} />
            </>
          )}
          <Button data-size="sm" data-variant="outline" onClick={() => onOpen(row.target)}>
            Open ticket
          </Button>
        </div>
      </ScrollArea>
    </aside>
  );
}
