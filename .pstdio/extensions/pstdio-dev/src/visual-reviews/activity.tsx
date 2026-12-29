import { Box, HStack, Icon, Stack, Text } from "@chakra-ui/react";
import { CircleCheck, CircleDashed, CircleX, RefreshCw } from "lucide-react";
import type { Review, ReviewEvent } from "./types";

const states = {
  submitted: { label: "Pending", icon: CircleDashed, color: "fg.muted" },
  updated: { label: "Updated", icon: RefreshCw, color: "fg.info" },
  approved: { label: "Approved", icon: CircleCheck, color: "fg.success" },
  rejected: { label: "Rejected", icon: CircleX, color: "fg.error" },
};

export const reviewStatus = (review: Review) => review.decision?.status ?? review.activity[0]?.kind ?? "submitted";

export const Status = (props: { kind: ReviewEvent["kind"] }) => {
  const { kind } = props;
  const { icon, color, label } = states[kind];
  return (
    <HStack gap="xs" color={color} textStyle="label/S/medium">
      <Icon as={icon} size="sm" aria-hidden="true" />
      <Text>{label}</Text>
    </HStack>
  );
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const ActivityRow = (props: { event: ReviewEvent }) => {
  const { event } = props;
  const { kind, at, source } = event;
  const { label, icon, color } = states[kind];
  let title = label;
  let detail = "";
  if (kind === "submitted" || kind === "updated") {
    title = kind === "submitted" ? "Submitted for review" : "Updated for review";
    detail = event.changes ?? "";
  }
  if (kind === "rejected") detail = event.comment;
  return (
    <HStack align="start" gap="sm" py="xs">
      <Icon as={icon} color={color} size="sm" aria-hidden="true" />
      <Stack gap="2xs" minW="0" flex="1">
        <HStack wrap="wrap" gap="xs">
          <Text textStyle="label/M/medium">{title}</Text>
          <Text color="fg.muted" textStyle="label/S/regular" overflowWrap="anywhere">
            {source}
          </Text>
          {at && Number.isFinite(Date.parse(at)) && (
            <Text as="time" ml="auto" color="fg.muted" textStyle="label/S/regular">
              {dateFormat.format(new Date(at))}
            </Text>
          )}
        </HStack>
        {detail && (
          <Text whiteSpace="pre-wrap" overflowWrap="anywhere" textStyle="label/M/regular">
            {detail}
          </Text>
        )}
      </Stack>
    </HStack>
  );
};

export const Activity = (props: { events: ReviewEvent[] }) => {
  const { events } = props;
  return (
    <Box as="section" aria-label="Activity" borderTopWidth="1px" borderColor="border.subtle" pt="sm">
      <Text textStyle="label/M/medium" mb="xs">
        Activity
      </Text>
      <Stack gap="xs">
        {events.map((event, i) => (
          <ActivityRow key={`${event.source}-${event.kind}-${events.length - i}`} event={event} />
        ))}
      </Stack>
    </Box>
  );
};
