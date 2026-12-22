import type { CollectionPageRequest } from "@pstdio/sdk/extensions";

export type Continuation = Pick<CollectionPageRequest, "offset" | "cursor" | "revision"> & {
  key: string;
  previous?: CollectionPageRequest[];
  restorePages?: number;
  staleRevision?: string;
};

// Replay an accumulated range at a single revision. A directly numbered page
// has no prefix to rebuild and starts again at the first page.
export const restartWindow = (position: Continuation) => {
  if (!position.previous?.length) return;
  return {
    key: position.key,
    offset: 0,
    restorePages: position.restorePages ?? position.previous.length + 1,
    staleRevision: position.revision,
  } satisfies Continuation;
};

export function nextWindow(
  key: string,
  previous: CollectionPageRequest[] = [],
  request: CollectionPageRequest,
  count: number,
  page: { cursor?: string | null; revision: string },
  restorePages?: number,
): Continuation | undefined {
  if (!page.cursor || !count) return;
  return {
    key,
    previous: [...previous, request],
    offset: request.offset + count,
    cursor: page.cursor,
    revision: page.revision,
    ...(restorePages && previous.length + 2 < restorePages ? { restorePages } : {}),
  };
}
