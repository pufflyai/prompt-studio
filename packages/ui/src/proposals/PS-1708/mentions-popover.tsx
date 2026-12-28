import { Box, useSlotRecipe } from "@chakra-ui/react";
import { AtSign, User } from "lucide-react";
import { useState } from "react";
import { ListRow } from "../../components/list-row/list-row";
import { PopoverHeader } from "../../components/overlays/popover-header";
import { EmptyState } from "../../components/primitives/empty-state";
import { ScopedPopover as Popover } from "../../utils/scoped-overlays";
import { Portal } from "../../utils/ui-scope";
import { type Comment, people } from "./mention-data";

interface MentionsPopoverProps {
  mentions: Comment[];
  read: ReadonlySet<string>;
  onOpen: (id: string) => void;
}

const UnreadDot = () => (
  <Box as="span" role="img" aria-label="Unread" boxSize="1.5" bg="fg.info" borderRadius="full" flexShrink="0" />
);

/** The Mentions status bar item. Its dot stays until every mention was opened. */
export const MentionsPopover = (props: MentionsPopoverProps) => {
  const { mentions, read, onOpen } = props;
  const [open, setOpen] = useState(false);
  const styles = useSlotRecipe({ key: "statusBar" })();
  return (
    <Popover.Root
      open={open}
      onOpenChange={(event) => setOpen(event.open)}
      variant="widget"
      positioning={{ placement: "top-end", offset: { mainAxis: 4 } }}
    >
      <Popover.Trigger asChild>
        <Box as="button" css={styles.item} position="relative" alignItems="center" gap="1.5">
          <AtSign size={14} aria-hidden />
          Mentions
          {mentions.some((item) => !read.has(item.id)) ? <UnreadDot /> : null}
        </Box>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content w="22rem" aria-label="Mentions">
            <PopoverHeader icon={<AtSign size={16} />} title={<Popover.Title>Mentions</Popover.Title>} />
            <Popover.Body>
              {mentions.map((item) => (
                <ListRow
                  key={item.id}
                  variant="full-width"
                  label={`${people.find((person) => person.id === item.author)?.name ?? item.author} in PS-123`}
                  description={item.body}
                  icon={<User size={14} aria-hidden />}
                  endContent={read.has(item.id) ? undefined : <UnreadDot />}
                  onActivate={() => {
                    setOpen(false);
                    onOpen(item.id);
                  }}
                />
              ))}
              {!mentions.length && (
                <EmptyState size="sm" title="No mentions" description="Comments that mention you appear here." />
              )}
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
