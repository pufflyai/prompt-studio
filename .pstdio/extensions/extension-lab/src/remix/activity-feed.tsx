import { Box, Link, Text } from "@chakra-ui/react";
import { Activity } from "@pstdio/ui";
import { RichMessage } from "@pstdio/ui/rich-text";
import type { ActivityEntry } from "./commands";

type EntryChange = NonNullable<ActivityEntry["entry"]["changes"]>[number];

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });
const oneLine = (text: string) => text.replaceAll(" ", "\u00a0");
const timeAgo = (createdAt: string) => {
  const minutes = Math.floor((Date.now() - Date.parse(createdAt)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return oneLine(relative.format(-minutes, "minute"));
  if (minutes < 1440) return oneLine(relative.format(-Math.floor(minutes / 60), "hour"));
  return oneLine(relative.format(-Math.floor(minutes / 1440), "day"));
};

interface ItemProps {
  item: ActivityEntry;
  onOpen(issueId: string): void;
}

const IssueLink = ({ item, onOpen }: ItemProps) => (
  // An anchor and not a button: a long title has to wrap with the sentence around it.
  <Link
    href="#"
    color="fg"
    display="inline"
    onClick={(event) => {
      event.preventDefault();
      onOpen(item.entry.resource.id);
    }}
  >
    {item.title}
  </Link>
);

const newValue = (change: EntryChange) => change.afterLabel ?? String(change.after);

const Change = (props: ItemProps) => {
  const { changes = [] } = props.item.entry;
  const [change] = changes;
  const issue = <IssueLink {...props} />;
  if (!change) return <>created {issue}</>;
  if (changes.length > 1)
    return (
      <>
        changed {issue}: {changes.map((item) => `${item.field} to ${newValue(item)}`).join(", ")}
      </>
    );
  return (
    <>
      {change.field === "status" ? "moved" : `set the ${change.field} of`} {issue} to {newValue(change)}
    </>
  );
};

/** Activity parts from @pstdio/ui: a comment is a card, and a change is one sentence on a timeline. */
export const ActivityItem = (props: ItemProps) => {
  const { entry } = props.item;
  const actor = { name: entry.author.type === "system" ? "Zipline" : entry.author.name };
  if (entry.kind === "change")
    return (
      <Activity.Timeline>
        {/* The name is part of the sentence, so a long title wraps under it and not beside it. */}
        <Activity.Event icon={<Activity.Avatar actor={actor} />} px="sm">
          <Box as="span">
            <Text as="span" color="fg" fontWeight="medium">
              {actor.name}
            </Text>{" "}
            <Change {...props} />, {timeAgo(entry.createdAt)}
          </Box>
        </Activity.Event>
      </Activity.Timeline>
    );
  return (
    <Activity.Comment size="compact" actor={actor} timestamp={timeAgo(entry.createdAt)}>
      <RichMessage defaultState={entry.body} fullWidth />
      <Text textStyle="label/S/regular" color="fg.muted" pt="xs">
        on <IssueLink {...props} />
      </Text>
    </Activity.Comment>
  );
};
