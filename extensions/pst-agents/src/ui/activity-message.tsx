import { Button, Spinner, Text } from "@chakra-ui/react";
import { LazyRichMessage, resolveIconComponent } from "@pstdio/ui";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import type { ActivityTurn, ThreadView } from "./activity-view";

export type MessagePart = "opening" | "answer";

export const ExpandIcon = resolveIconComponent("chevrons-up-down");
export const CollapseIcon = resolveIconComponent("chevrons-down-up");

interface MessageTextProps {
  message: { text: string; truncated?: boolean };
  part: MessagePart;
  turn: Pick<ActivityTurn, "id" | "canOpen" | "status">;
  view: ThreadView;
  /** Places the text, and the button that spans the card below it. */
  children(text: ReactNode, toggle?: ReactNode): ReactNode;
}

/** A message in a thread. Activity loads the start of a long one and reads the rest when it is expanded. */
export function MessageText({ message, part, turn, view, children }: MessageTextProps) {
  const { t, linkHandler, readMessage, onExpand } = view;
  const [full, setFull] = useState<{ text: string | null; version: string }>();
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const completed = turn.status === "completed";
  // The loaded text is out of date once the run ends or the start of the message changes.
  const version = JSON.stringify([completed, message.text]);
  const text = (expanded && message.truncated && full?.text) || message.text;
  const more = message.text ? t("agents.showFullMessage", "Show full message") : t("agents.showReply", "Show reply");

  async function load() {
    if (!readMessage) return null;
    setLoading(true);
    setFailed(false);
    try {
      const loaded = await readMessage(turn.id, part);
      // Keep what the reader already sees when the message can no longer be found.
      if (loaded || !message.text) setFull({ text: loaded, version });
      else setFailed(true);
      return loaded;
    } catch {
      setFailed(true);
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function toggle() {
    if (expanded) return setExpanded(false);
    if (loading) return;
    // A message can still grow while its run is active, so read it again each time.
    const current = completed && full?.text && full.version === version;
    if (!current && !(await load())) return;
    onExpand();
    setExpanded(true);
  }

  const outdated = expanded && !!message.truncated && !loading && !failed && full?.version !== version;
  const refresh = useEffectEvent(() => void load());
  useEffect(() => {
    if (outdated) refresh();
  }, [outdated]);

  if (full?.text === null && !message.text)
    return children(
      <Text role="status" textStyle="label/S/regular" color="fg.muted">
        {t("agents.noReply", "This run ended without a reply.")}
      </Text>,
    );
  const Icon = expanded ? CollapseIcon : ExpandIcon;
  return children(
    text && <LazyRichMessage key={text} defaultState={text} linkHandler={linkHandler} fullWidth />,
    message.truncated && turn.canOpen && readMessage && (
      <>
        {failed && (
          <Text role="alert" textStyle="label/S/regular" color="fg.error" textAlign="center">
            {t("agents.messageFailed", "Could not load the full message. Try again.")}
          </Text>
        )}
        <Button
          size="xs"
          width="full"
          type="button"
          variant="ghost"
          aria-expanded={expanded}
          // A disabled button would drop keyboard focus while the message loads.
          aria-busy={loading}
          onClick={() => void toggle()}
        >
          {loading ? <Spinner size="xs" /> : Icon && <Icon />}
          {expanded ? t("agents.showLess", "Show less") : more}
        </Button>
      </>
    ),
  );
}
