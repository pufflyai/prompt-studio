import { Box } from "@chakra-ui/react";
import { useState } from "react";
import type { PlanRow } from "../contracts";
import { GraphCard } from "./graph-card";
import { TicketRequestsDialog } from "./ticket-requests-dialog";

export function CardNeedsAttentionPreview(props: { row: PlanRow }) {
  const [row, setRow] = useState(props.row);
  const [pendingOnly, setPendingOnly] = useState(() => row.requests.some(({ state }) => state === "open"));
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  return (
    <>
      <Box position="relative" minH="xs">
        <GraphCard
          row={row}
          x={0}
          y={0}
          dropBefore={false}
          onSelect={() => {}}
          onOpenRequests={() => {
            setPendingOnly(row.requests.some(({ state }) => state === "open"));
            setTrigger(document.activeElement as HTMLElement | null);
            setOpen(true);
          }}
          onDragStart={() => {}}
          onDragOver={() => {}}
          onDrop={() => {}}
        />
      </Box>
      <TicketRequestsDialog
        rows={[row]}
        title={`${row.shorthand} · ${row.title}`}
        open={open}
        pendingOnly={pendingOnly}
        trigger={trigger}
        onClose={() => setOpen(false)}
        onAnswer={async (id, response) => {
          setRow((current) => ({
            ...current,
            requests: current.requests.map((request) =>
              request.id === id
                ? {
                    ...request,
                    state: "answered",
                    outcome: {
                      kind: "answered",
                      at: "2026-11-03T12:00:00.000Z",
                      by: { type: "human", id: "demo", displayName: "User" },
                      response,
                    },
                  }
                : request,
            ),
          }));
        }}
        onOpenChat={async () => {
          throw new Error("Session navigation is unavailable in this isolated preview.");
        }}
      />
    </>
  );
}
