import { Button, Flex, Popover, Portal, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";

export interface ResourceParticipantsProps {
  people: readonly { personId: string; displayName: string; presenting?: string }[];
  visible: boolean;
  available: boolean;
  following?: string;
  canReturn?: boolean;
  onVisibility(visible: boolean): void;
  onFollow?(viewId?: string): void;
  onReturn?(): void;
  children?: ReactNode;
}
export const ResourceParticipants = (props: ResourceParticipantsProps) => {
  const { people, visible, available, following, onFollow } = props;
  const presenter = people.find((p) => p.presenting && p.presenting === following);
  const count = visible && available ? people.length + 1 : 0;
  const label = visible ? "Live unavailable" : "Join live";
  return (
    <Flex align="center" gap="xs" wrap="wrap" data-canvas-control>
      <Popover.Root positioning={{ placement: "bottom-start" }}>
        <Popover.Trigger asChild>
          <Button
            size="xs"
            variant="outline"
            aria-label={count ? `${count} ${count === 1 ? "person" : "people"} here. Visible to teammates` : label}
          >
            {count ? (
              <>
                <span aria-hidden>●</span>
                {count}
                <Text as="span" hideBelow="md">
                  here · Visible
                </Text>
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
                  {visible && available && (
                    <>
                      {people.map((p) => (
                        <Flex key={p.personId} align="center" justify="space-between" gap="xs">
                          <Text>{p.displayName}</Text>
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
