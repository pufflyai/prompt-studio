import { Button, HStack, Spinner, Text } from "@chakra-ui/react";
import { LazyRichMessage } from "@pstdio/ui";
import { useState } from "react";
import type { ActivityTurn, ThreadView } from "./activity-view";

export type MessagePart = "opening" | "answer";

interface MessageTextProps {
  message: { text: string; truncated?: boolean };
  part: MessagePart;
  turn: Pick<ActivityTurn, "id" | "canOpen" | "status">;
  view: ThreadView;
}

/** A message in a thread. Activity loads the start of a long one and reads the rest when it is expanded. */
export function MessageText({ message, part, turn, view }: MessageTextProps) {
  const { t, linkHandler, readMessage, onExpand } = view;
  const [full, setFull] = useState<string | null>();
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const text = (expanded && full) || message.text;

  const more = message.text ? t("agents.showMore", "Show more") : t("agents.showReply", "Show reply");

  async function toggle() {
    if (expanded) return setExpanded(false);
    // A message can still grow while its run is active, so read it again each time.
    if (full && turn.status === "completed") {
      onExpand();
      return setExpanded(true);
    }
    if (!readMessage || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const loaded = await readMessage(turn.id, part);
      setFull(loaded);
      if (!loaded) return setFailed(!!message.text);
      onExpand();
      setExpanded(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  if (full === null && !message.text)
    return (
      <Text role="status" textStyle="label/S/regular" color="fg.muted">
        {t("agents.noReply", "This run ended without a reply.")}
      </Text>
    );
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
