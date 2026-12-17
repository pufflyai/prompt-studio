import { Box, Button, Stack, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { type ActivityTurn, ActivityView } from "./activity-view";
import { restoredActivity, useActivityLinks, useLoadThroughReply } from "./use-activity-links";

export default { title: "Extensions/Supervisor/Activity links", fullscreen: true };

const t = (_: string, fallback?: string, args?: Record<string, unknown>) =>
  (fallback ?? "").replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(args?.[key] ?? ""));

const ticket = "pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner&projectId=planner-project";
const ticketPath = `/projects/planner-project/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticket)}`;

const turn = (id: string, markdown: string, answer: string): ActivityTurn => ({
  id,
  threadId: "planning",
  actor: { name: "You" },
  createdAt: new Date(Date.now() - 60 * 60000).toISOString(),
  markdown,
  answer: { text: answer, createdAt: Date.now() - 59 * 60000, truncated: false },
  actions: [],
  status: "completed",
  startsSession: id === "linked",
  canReply: true,
  canOpen: false,
  needsResolution: false,
});

// The linked reply is first; later replies push it out of view and off the newest page, as in a long thread.
const pageSize = 12;
const items: ActivityTurn[] = [
  turn(
    "linked",
    "File the narrow-layout bug in the Planner project.",
    `I created [PS-7](${ticketPath}) in Planner. The full link is http://127.0.0.1:19840${ticketPath}.`,
  ),
  ...Array.from({ length: 14 }, (_, index) =>
    turn(`later-${index}`, `Follow-up question ${index + 1}`, `Answer ${index + 1}. `.repeat(30)),
  ),
];

interface HostCall {
  kind: "params" | "navigate" | "popup";
  value: unknown;
}

/**
 * Activity with a stand-in host. Following a link leaves Activity, as a project switch does;
 * Back mounts it again from the saved page parameters, as the browser does after a reload.
 * Activity reads the newest page first, so after Back it must load older pages to reach the reply.
 */
export const FollowAndReturn = { render: FollowAndReturnPreview };

function FollowAndReturnPreview() {
  const [calls, setCalls] = useState<HostCall[]>([]);
  const [params, setParams] = useState<Record<string, unknown>>({ thread: "planning" });
  const [left, setLeft] = useState<string>();
  const [mount, setMount] = useState(0);
  useEffect(() => {
    const open = window.open;
    window.open = (url) => {
      setCalls((current) => [...current, { kind: "popup", value: String(url) }]);
      return null;
    };
    return () => {
      window.open = open;
    };
  }, []);
  const host = {
    page: {
      updateParams: async (next: Record<string, unknown>) => {
        setCalls((current) => [...current, { kind: "params", value: next }]);
        setParams((current) => ({ ...current, ...next }));
      },
    },
    navigation: {
      open: async (target: { kind: "href"; href: string }) => {
        setCalls((current) => [...current, { kind: "navigate", value: target.href }]);
        setLeft(target.href);
      },
    },
  };
  // Activity fills the frame; the host log overlays it so the frame keeps its height.
  return (
    <>
      <Box
        as="pre"
        aria-label="Host calls"
        position="fixed"
        insetInline="0"
        bottom="0"
        zIndex="2"
        fontSize="2xs"
        maxH="16"
        overflow="auto"
        p="xs"
        bg="bg.muted"
        whiteSpace="pre-wrap"
      >
        {JSON.stringify(calls)}
      </Box>
      {left ? (
        <Stack h="100dvh" p="md" gap="sm" align="start">
          <Text>Opened {left}</Text>
          <Button
            onClick={() => {
              setLeft(undefined);
              setMount((value) => value + 1);
            }}
          >
            Back
          </Button>
        </Stack>
      ) : (
        // Before the link, older pages were already loaded by scrolling up.
        <LinkedActivity key={mount} host={host} params={params} initialPages={mount ? 1 : 2} />
      )}
    </>
  );
}

function LinkedActivity({
  host,
  params,
  initialPages,
}: {
  host: Parameters<typeof useActivityLinks>[0];
  params: Record<string, unknown>;
  initialPages: number;
}) {
  const [restored] = useState(() => restoredActivity(params));
  const [thread, setThread] = useState(restored.thread);
  const [error, setError] = useState<string>();
  const linkHandler = useActivityLinks(host, thread, setError);
  const [pages, setPages] = useState(initialPages);
  const [loading, setLoading] = useState(false);
  const all = thread ? items.filter((item) => item.threadId === thread) : items;
  const shown = all.slice(-pages * pageSize);
  const stopSeeking = useLoadThroughReply(
    restored.reply,
    shown.map((item) => item.id),
    {
      hasMore: shown.length < all.length,
      loadMore: () => {
        if (loading) return;
        setLoading(true);
        setTimeout(() => {
          setPages((value) => value + 1);
          setLoading(false);
        }, 100);
      },
    },
  );
  return (
    <ActivityView
      t={t}
      enabled
      name="Supervisor"
      error={error}
      queryThread={thread}
      focusId={restored.reply}
      linkHandler={linkHandler}
      drafts={{}}
      files={{}}
      upcoming={[]}
      items={shown}
      onFiles={() => {}}
      onDraft={() => {}}
      onSubmit={() => {}}
      onCancelUpcoming={() => {}}
      onThread={(next) => {
        setThread(next);
        stopSeeking();
      }}
      onToggle={() => {}}
      onAction={() => {}}
    />
  );
}
