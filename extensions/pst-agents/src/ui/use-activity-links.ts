import type { PageParamValue } from "@pstdio/sdk/extensions";
import { useEffect, useRef, useState } from "react";
import { type ActivitySource, createActivityLinks, watchActivityLinks } from "./activity-links";

interface ActivityLinkHost {
  page: { updateParams(params: Readonly<Record<string, PageParamValue | null>>): Promise<unknown> };
  navigation: { open(target: { kind: "href"; href: string }): Promise<void> };
}

/** Restore state read from page parameters after Back from a followed link. */
export const restoredActivity = (params: Record<string, unknown>) => ({
  thread: typeof params.thread === "string" ? params.thread : undefined,
  reply: typeof params.reply === "string" ? params.reply : undefined,
  // An answer can load after its prompt; Back waits for the part the link was in.
  part: params.part === "prompt" ? ("prompt" as const) : ("answer" as const),
});

/**
 * Open Prompt Studio links in Activity through the host. Before leaving, the shown thread and the
 * message the link came from are saved in the page parameters; the host replaces the current
 * history entry, so Back returns to them.
 */
export function useActivityLinks(
  host: ActivityLinkHost,
  thread: string | undefined,
  onError: (message: string) => void,
) {
  const source = useRef<ActivitySource>(undefined);
  const current = useRef({ thread, onError });
  current.current = { thread, onError };
  const [handler] = useState(() =>
    createActivityLinks(
      async (href) => {
        const reply = source.current;
        if (reply)
          await host.page
            .updateParams({ thread: current.current.thread ?? null, reply: reply.id, part: reply.part })
            .catch(() => undefined);
        await host.navigation.open({ kind: "href", href });
      },
      (message) => current.current.onError(message),
    ),
  );
  useEffect(
    () =>
      watchActivityLinks(window, handler, (next) => {
        source.current = next;
      }),
    [handler],
  );
  return handler;
}

/** The item IDs of the shown scope's current page, or undefined until that page arrives. */
export const restorableIds = (data: { threadId?: string; items: { id: string }[] } | undefined, thread?: string) =>
  data && data.threadId === thread ? data.items.map((item) => item.id) : undefined;

interface RestorePages {
  /** Undefined until the shown scope's first page arrives. */
  ids: string[] | undefined;
  hasMore: boolean;
  /** An older page failed; wait for an explicit retry. */
  failed: boolean;
  loadMore(): void;
}

/** The next step toward showing the restored reply. */
export const restoreStep = (reply: string | undefined, { ids, hasMore, failed }: Omit<RestorePages, "loadMore">) => {
  if (!reply || ids?.includes(reply)) return "done";
  if (!ids || failed) return "wait";
  // A deleted reply stops at the oldest page, and Activity stays at the latest message.
  return hasMore ? "load" : "done";
};

/**
 * Load older pages until the restored reply is shown, so Activity can scroll to it after Back.
 * Returns a function that stops.
 */
export function useLoadThroughReply(reply: string | undefined, pages: RestorePages) {
  const [seeking, setSeeking] = useState(!!reply);
  const step = seeking ? restoreStep(reply, pages) : "done";
  useEffect(() => {
    if (seeking && step === "done") setSeeking(false);
    // Loading is a no-op while a page is in flight.
    if (step === "load") pages.loadMore();
  });
  return () => setSeeking(false);
}
