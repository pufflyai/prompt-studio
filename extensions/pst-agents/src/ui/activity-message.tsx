import { Button, HStack, Spinner, Text } from "@chakra-ui/react";
import { LazyRichMessage } from "@pstdio/ui";
import { useState } from "react";
import type { ActivityTurn, ThreadView } from "./activity-view";

export type MessagePart = "opening" | "answer";

interface MessageTextProps {
  message: { text: string; truncated?: boolean };
  part: MessagePart;
  turn: Pick<ActivityTurn, "id" | "canOpen">;
  view: ThreadView;
}

/** A message in a thread. Activity loads the start of a long one and reads the rest when it is expanded. */
export function MessageText({ message, part, turn, view }: MessageTextProps) {
  const { t, linkHandler, readMessage, onExpand } = view;
  const [full, setFull] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const text = expanded && full !== undefined ? full : message.text;

  const more = message.text ? t("agents.showMore", "Show more") : t("agents.showReply", "Show reply");

  async function toggle() {
    if (expanded) return setExpanded(false);
    onExpand();
    if (full !== undefined) return setExpanded(true);
    if (!readMessage || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      setFull(await readMessage(turn.id, part));
      // The reader may have returned to the end of the list while the message loaded.
      onExpand();
      setExpanded(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {text && <LazyRichMessage key={text} defaultState={text} linkHandler={linkHandler} fullWidth />}
      {message.truncated && turn.canOpen && readMessage && (
        <HStack gap="xs">
          <Button
            size="2xs"
            type="button"
            variant="ghost"
            aria-expanded={expanded}
            // A disabled button would drop keyboard focus while the message loads.
            aria-busy={loading}
            onClick={() => void toggle()}
          >
            {loading && <Spinner size="xs" />}
            {expanded ? t("agents.showLess", "Show less") : more}
          </Button>
          {failed && (
            <Text role="alert" textStyle="label/S/regular" color="fg.error">
              {t("agents.messageFailed", "Could not load the full message. Try again.")}
            </Text>
          )}
        </HStack>
      )}
    </>
  );
}
