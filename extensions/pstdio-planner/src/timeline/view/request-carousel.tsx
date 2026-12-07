import { Button, Text } from "@chakra-ui/react";
import { useState } from "react";
import type { ReviewRequestView } from "../../data/review-request-types";
import { RequestForm, type RequestHandlers } from "./request-form";

interface RequestCarouselProps extends RequestHandlers {
  requests: ReviewRequestView[];
}

export function RequestCarousel(props: RequestCarouselProps) {
  const { requests, onAnswer, onOpenChat } = props;
  const [answered, setAnswered] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const pending = requests.filter((request) => !answered.includes(request.id));
  const index = Math.max(
    0,
    pending.findIndex(({ id }) => id === selectedId),
  );
  const active = pending[index];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
      {!active ? <p style={{ color: "var(--ui-muted-foreground)" }}>Nothing needs attention.</p> : null}
      {pending.length > 1 ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--pstdio-space-md, 0.5rem)",
            justifyContent: "space-between",
          }}
        >
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setSelectedId(pending[(index + pending.length - 1) % pending.length]!.id)}
          >
            Previous
          </Button>
          <Text textStyle="label/S/regular" aria-live="polite">
            {index + 1} of {pending.length}
          </Text>
          <Button size="xs" variant="ghost" onClick={() => setSelectedId(pending[(index + 1) % pending.length]!.id)}>
            Next
          </Button>
        </div>
      ) : null}
      {/* Keep every pending form mounted so navigation and live refreshes preserve drafts. */}
      {pending.map((request) => (
        <div
          key={request.id}
          hidden={request.id !== active?.id}
          style={{
            flexDirection: "column",
            gap: "var(--pstdio-space-md, 0.5rem)",
            display: request.id === active?.id ? "flex" : "none",
          }}
        >
          <RequestForm
            request={request}
            onAnswer={async (id, response) => {
              await onAnswer(id, response);
              setSelectedId(pending[(index + 1) % pending.length]?.id);
              setAnswered((current) => [...current, id]);
            }}
            onOpenChat={onOpenChat}
          />
        </div>
      ))}
    </div>
  );
}
