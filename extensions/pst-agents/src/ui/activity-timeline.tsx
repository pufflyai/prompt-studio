import { HStack } from "@chakra-ui/react";
import { Activity } from "@pstdio/ui";
import type { ComponentProps } from "react";

export function ActivityTimeline(props: ComponentProps<typeof Activity.Timeline>) {
  return <Activity.Timeline gap="0" {...props} />;
}

// Keep a single flex child inside the shared event's wrapping title.
export function TimelineEvent({
  singleLine,
  children,
  ...props
}: ComponentProps<typeof Activity.Event> & { singleLine?: boolean }) {
  return (
    <Activity.Event {...props}>
      {singleLine ? (
        <HStack as="span" minW="0" width="100vw" maxW="full" whiteSpace="nowrap" gap="xs">
          {children}
        </HStack>
      ) : (
        children
      )}
    </Activity.Event>
  );
}
