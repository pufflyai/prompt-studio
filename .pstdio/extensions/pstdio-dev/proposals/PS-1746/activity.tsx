import { Icon, Text } from "@chakra-ui/react";
import { Activity, Chip } from "@pstdio/ui";
import { CircleCheck, CircleDashed, CircleX, MessageSquareDiff, PackageCheck, RefreshCw } from "lucide-react";
import type { Review, ReviewEvent } from "./types";

export const states = {
  submitted: { label: "Pending", icon: CircleDashed, color: "fg.muted", action: "Submitted for review" },
  updated: { label: "Updated", icon: RefreshCw, color: "fg.info", action: "Updated for review" },
  implemented: { label: "Implemented", icon: PackageCheck, color: "fg.success", action: "Implemented" },
  approved: { label: "Approved", icon: CircleCheck, color: "fg.success", action: "Approved" },
  "changes-requested": {
    label: "Changes requested",
    icon: MessageSquareDiff,
    color: "fg.warning",
    action: "Changes requested",
  },
  rejected: { label: "Rejected", icon: CircleX, color: "fg.error", action: "Rejected" },
};

export const reviewStatus = (review: Review) => review.decision?.status ?? review.activity[0]?.kind ?? "submitted";

export const Status = (props: { kind: ReviewEvent["kind"] }) => {
  const { icon, color, label } = states[props.kind];
  return (
    <Chip color={color}>
      <Icon as={icon} size="xs" aria-hidden="true" />
      {label}
    </Chip>
  );
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const ReviewEventRow = (props: { event: ReviewEvent }) => {
  const { event } = props;
  const { kind, at } = event;
  const { action, icon, color } = states[kind];
  let detail: string | undefined;
  if (kind === "rejected" || kind === "changes-requested") detail = event.comment;
  if (kind === "submitted" || kind === "updated") detail = event.changes;
  return (
    <Activity.Event pb="sm" icon={<Icon as={icon} size="sm" aria-hidden="true" />} iconColor={color}>
      <Text as="span" color="fg" textStyle="label/S/medium">
        {action}
      </Text>
      {at && Number.isFinite(Date.parse(at)) && <time dateTime={at}>· {dateFormat.format(new Date(at))}</time>}
      {detail && (
        <Text as="span" w="full" color="fg" whiteSpace="pre-wrap" overflowWrap="anywhere" textStyle="label/M/regular">
          {detail}
        </Text>
      )}
    </Activity.Event>
  );
};

export const ReviewActivity = (props: { events: ReviewEvent[] }) => {
  const { events } = props;
  return (
    <Activity.Root as="section" aria-label="Activity" borderTopWidth="1px" borderColor="border.subtle" pt="sm">
      <Activity.Header />
      <Activity.Timeline>
        {events.map((event, i) => (
          <ReviewEventRow key={`${event.source}-${event.kind}-${events.length - i}`} event={event} />
        ))}
      </Activity.Timeline>
    </Activity.Root>
  );
};
