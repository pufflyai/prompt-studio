import { Badge, Box, Button, Text } from "@chakra-ui/react";
import { Check, ExternalLink, FilePenLine, History, RotateCcw } from "lucide-react";
import { useEffect, useRef } from "react";
import { Activity } from "@/components/activity";
import { AlertMessage } from "@/components/primitives/alert";
import { CommentComposer } from "./comment-composer";
import { author, type ResourceEvent, type ReviewEntry, type ReviewThread } from "./review-fixtures";
import { findQuote } from "./review-text";
import type { ResourceActivityController } from "./use-resource-activity";

interface ResourceActivityProps {
  controller: ResourceActivityController;
}
interface ThreadProps {
  thread: ReviewThread;
  controller: ResourceActivityController;
}

function EntryBody({
  entry,
  thread,
  controller,
}: {
  entry: ReviewEntry;
  thread: ReviewThread;
  controller: ResourceActivityController;
}) {
  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
      <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{entry.text}</p>
      {entry.target && (
        <Badge variant="chip" alignSelf="start">
          @{entry.target.handle}
        </Badge>
      )}
      {entry.handoff === "starting" && (
        <Button variant="ghost" size="xs" loading>
          Starting session…
        </Button>
      )}
      {entry.handoff === "failed" && (
        <AlertMessage
          status="error"
          title="Session could not start"
          endElement={<Button onClick={() => controller.startHandoff(thread, entry)}>Retry handoff</Button>}
        >
          Your comment is kept.
        </AlertMessage>
      )}
      {entry.session && (
        <Button variant="ghost" size="xs" alignSelf="start" onClick={() => controller.setSession(entry.session)}>
          <ExternalLink />
          Open session · 0.6s
        </Button>
      )}
    </div>
  );
}

function ActivityThread({ thread, controller }: ThreadProps) {
  const root = useRef<HTMLDivElement>(null);
  const first = thread.entries[0];
  const draft = controller.draft?.threadId === thread.id ? controller.draft : undefined;
  const isReplying = Boolean(draft);
  useEffect(() => {
    if (!controller.focusRequest || controller.activeId !== thread.id) return;
    root.current?.scrollIntoView({ block: "center" });
    if (isReplying) root.current?.querySelector<HTMLInputElement>("input")?.focus();
    else root.current?.focus({ preventScroll: true });
  }, [controller.activeId, controller.focusRequest, isReplying, thread.id]);
  return (
    <Box ref={root} tabIndex={-1} aria-label="Activity comment">
      <Activity.Comment
        actor={author}
        timestamp={thread.timestamp ?? "Just now"}
        actions={
          <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
            {thread.resolved && (
              <Badge variant="chip">
                <Check />
                Resolved
              </Badge>
            )}
            <Button variant="ghost" size="2xs" onClick={() => controller.resolve(thread)}>
              {thread.resolved ? <RotateCcw /> : <Check />}
              {thread.resolved ? "Reopen" : "Resolve"}
            </Button>
          </div>
        }
        replies={thread.entries.slice(1).map((entry) => (
          <Activity.Reply key={entry.id} actor={author} timestamp="Just now">
            <EntryBody entry={entry} thread={thread} controller={controller} />
          </Activity.Reply>
        ))}
        composer={
          draft ? (
            <CommentComposer draft={draft} onChange={controller.setDraft} onSubmit={controller.submit} />
          ) : undefined
        }
      >
        <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
          {thread.quote && (
            <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
              <Text color="fg.muted" textStyle="paragraph/S/regular">
                “{thread.quote}”
              </Text>
              {!findQuote(controller.documentText, thread.quote) && (
                <Badge variant="chip" alignSelf="start">
                  Text no longer in resource
                </Badge>
              )}
            </div>
          )}
          {first && <EntryBody entry={first} thread={thread} controller={controller} />}
          {!draft && (
            <Button alignSelf="start" variant="ghost" size="2xs" onClick={() => controller.reply(thread)}>
              Reply
            </Button>
          )}
        </div>
      </Activity.Comment>
    </Box>
  );
}

function ChangeEvent({ event, controller }: { event: ResourceEvent; controller: ResourceActivityController }) {
  return (
    <Activity.Timeline>
      <Activity.Event actor={event.actor} icon={<History />} timestamp={event.timestamp}>
        {event.message}
        {event.change && (
          <Button variant="ghost" size="2xs" onClick={() => controller.setChange(event.change)}>
            <FilePenLine />
            View change
          </Button>
        )}
      </Activity.Event>
    </Activity.Timeline>
  );
}

export function ResourceActivity({ controller }: ResourceActivityProps) {
  const composer = useRef<HTMLDivElement>(null);
  const state = controller.activity;
  const draft = controller.draft;
  useEffect(() => {
    if (!controller.focusRequest) return;
    if (controller.activeId) return;
    composer.current?.scrollIntoView({ block: "center" });
    composer.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [controller.focusRequest, controller.activeId]);
  if (!state) return null;
  return (
    <Activity.Root aria-label="Resource activity">
      <Activity.Header />
      <Activity.Feed>
        {state.items.map((item) =>
          item.kind === "event" ? (
            <ChangeEvent key={item.id} event={item} controller={controller} />
          ) : (
            <ActivityThread key={item.id} thread={item} controller={controller} />
          ),
        )}
        {state.items.length === 0 && (
          <Text color="fg.muted" textStyle="paragraph/S/regular">
            No activity yet
          </Text>
        )}
        {state.comments && draft && !draft.threadId && (
          <div ref={composer}>
            <CommentComposer draft={draft} onChange={controller.setDraft} onSubmit={controller.submit} />
          </div>
        )}
      </Activity.Feed>
    </Activity.Root>
  );
}
