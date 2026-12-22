import type { WebviewCommandQuery } from "@pstdio/sdk/extensions";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { useLayoutEffect } from "react";
import { reviewPageSize } from "../data/review-request-types";

type ReviewPage = { total: number } | { page: { filteredTotal: number } };
const totalOf = (value: ReviewPage) => ("total" in value ? value.total : value.page.filteredTotal);

// A retained empty page can predate a newly arrived request. Confirm its total before moving back.
export function useReviewPage<T extends ReviewPage>(
  query: WebviewCommandQuery<T>,
  value: T | undefined,
  error: Error | undefined,
  offset: number,
  move: (offset: number) => void,
) {
  const visible = useWebviewVisibility();
  const outside = value !== undefined && offset > 0 && offset >= totalOf(value);
  useLayoutEffect(() => {
    if (!outside || !visible || error) return;
    const owner = new AbortController();
    void query.refresh(owner.signal).then(
      (fresh) => {
        if (owner.signal.aborted || query.isDisposed()) return;
        const total = totalOf(fresh);
        if (offset >= total) move(Math.max(0, Math.floor((total - 1) / reviewPageSize) * reviewPageSize));
      },
      () => {},
    ); // The observed query already exposes failures and Retry.
    return () => owner.abort();
  }, [outside, visible, query, offset, move, error]);
  return outside;
}
