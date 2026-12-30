import { Button, Flex, Popover, Portal, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { presenceSummary } from "./board-state";

export interface ResourceParticipantsProps {
  people: readonly { personId: string; displayName: string; presenting?: string; self?: boolean; viewCount?: number }[];
  visible: boolean;
  available: boolean;
  following?: string;
  canReturn?: boolean;
  onVisibility(visible: boolean): void;
  onFollow?(viewId?: string): void;
  onReturn?(): void;
  onRetry?(): void;
  children?: ReactNode;
}
export const ResourceParticipants = (props: ResourceParticipantsProps) => {
  const { people, visible, available, following, onFollow } = props;
  const presenter = people.find((p) => p.presenting && p.presenting === following);
  const summary = presenceSummary(people);
  const count = visible && available ? summary.count : 0;
  const companion = people.find((person) => !person.self);
  const extra = summary.views > count ? `${summary.views} views` : companion?.displayName;
  const presence = `${count} ${count === 1 ? "person" : "people"} here`;
  const label = visible ? "Live unavailable" : "Join live";
  return (
    <Flex align="center" gap="xs" wrap="wrap" data-canvas-control>
      <Popover.Root positioning={{ placement: "bottom-start" }}>
        <Popover.Trigger asChild>
          <Button
            size="xs"
            variant="outline"
            maxW="full"
            aria-label={count ? `${presence}. Visible to teammates${extra ? `. ${extra}` : ""}` : label}
          >
            {count ? (
              <>
                <span aria-hidden>●</span>
                {count} here
                {extra && (
                  <Text as="span" truncate>
                    · {extra}
                  </Text>
                )}
              </>
            ) : (
              label
            )}
          </Button>
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content maxW="min(20rem, 95vw)">
              <Popover.Body>
                <Flex direction="column" gap="sm">
                  <Popover.Title>People here</Popover.Title>
                  <Text textStyle="body-sm">
                    {visible
                      ? "Project members on this resource can see you."
                      : "Joining shows your alias to project members on this resource."}
                  </Text>
                  <Button size="xs" variant="outline" onClick={() => props.onVisibility(!visible)}>
                    {visible ? "Leave live view" : "Join live view"}
                  </Button>
                  {visible && !available && <Text role="status">Reconnecting… You can keep editing.</Text>}
                  {visible && !available && props.onRetry && (
                    <Button size="xs" variant="outline" onClick={props.onRetry}>
                      Retry now
                    </Button>
                  )}
                  {visible && available && (
                    <>
                      {people.map((p) => (
                        <Flex key={p.personId} align="center" justify="space-between" gap="xs">
                          <Text>
                            {p.displayName}
                            {p.self && " (you)"}
                            {(p.viewCount ?? 1) > 1 && ` · ${p.viewCount! + Number(!!p.self)} views`}
                          </Text>
                          {p.presenting && onFollow && p.presenting !== following && (
                            <Button
                              size="xs"
                              variant="ghost"
                              aria-label={`Follow ${p.displayName}`}
                              onClick={() => onFollow(p.presenting)}
                            >
                              Follow
                            </Button>
                          )}
                        </Flex>
                      ))}
                      {props.children}
                    </>
                  )}
                </Flex>
              </Popover.Body>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover.Root>
      {presenter && (
        <>
          <Text role="status" textStyle="body-sm">
            Following {presenter.displayName}
          </Text>
          <Button size="xs" variant="outline" onClick={() => onFollow?.()}>
            Stop following
          </Button>
        </>
      )}
      {!presenter && props.canReturn && (
        <Button size="xs" variant="outline" onClick={props.onReturn}>
          Return to my view
        </Button>
      )}
    </Flex>
  );
};
