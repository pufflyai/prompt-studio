import { createElement, type FunctionComponent, lazy, type ReactNode, useState } from "react";
import { ErrorBoundary } from "./error-boundary";

// React.lazy remembers a rejected load. Share a fresh wrapper across retries
// and future mounts while keeping the identity of already mounted views.
export const createRetryableView = <Props extends object>(
  load: () => Promise<{ default: FunctionComponent<Props> }>,
  fallback: (props: Props, retry: () => void) => ReactNode,
  onError?: (error: Error) => void,
) => {
  let shared = lazy(load);
  return function DeferredView(props: Props) {
    const [{ View, attempt }, setAttempt] = useState({ View: shared, attempt: 0 });
    const retry = () => setAttempt({ View: shared, attempt: attempt + 1 });
    const failed = (error: Error) => {
      if (View === shared) shared = lazy(load);
      if (onError) onError(error);
      else console.error(error);
    };
    return (
      <ErrorBoundary key={attempt} onError={failed} fallback={fallback(props, retry)}>
        {createElement(View, props)}
      </ErrorBoundary>
    );
  };
};
