import type { PageParamValue } from "@pstdio/sdk/extensions";
import { useEffect, useRef, useState } from "react";
import { createActivityLinks, watchActivityLinks } from "./activity-links";

interface ActivityLinkHost {
  page: { updateParams(params: Readonly<Record<string, PageParamValue | null>>): Promise<unknown> };
  navigation: { open(target: { kind: "href"; href: string }): Promise<void> };
}

/** Restore state read from page parameters after Back from a followed link. */
export const restoredActivity = (params: Record<string, unknown>) => ({
  thread: typeof params.thread === "string" ? params.thread : undefined,
  reply: typeof params.reply === "string" ? params.reply : undefined,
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
  const source = useRef<string>(undefined);
  const current = useRef({ thread, onError });
  current.current = { thread, onError };
  const [handler] = useState(() =>
    createActivityLinks(
      async (href) => {
        const reply = source.current;
        if (reply)
          await host.page.updateParams({ thread: current.current.thread ?? null, reply }).catch(() => undefined);
        await host.navigation.open({ kind: "href", href });
      },
      (message) => current.current.onError(message),
    ),
  );
  useEffect(
    () =>
      watchActivityLinks(window, handler, (id) => {
        source.current = id;
      }),
    [handler],
  );
  return handler;
}

/**
 * Load older pages until the restored reply is shown, so Activity can scroll to it after Back.
 * `ids` is undefined until the current thread's first page arrives. Returns a function that stops.
 */
export function useLoadThroughReply(
  reply: string | undefined,
  ids: string[] | undefined,
  pages: { hasMore: boolean; loadMore(): void },
) {
  const [seeking, setSeeking] = useState(!!reply);
  const found = !!reply && !!ids?.includes(reply);
  useEffect(() => {
    if (!seeking || !ids) return;
    // A deleted reply stops at the oldest page, and Activity stays at the latest message.
    if (found || !pages.hasMore) setSeeking(false);
    else pages.loadMore();
  });
  return () => setSeeking(false);
}
