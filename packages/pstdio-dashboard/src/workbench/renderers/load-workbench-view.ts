import { LoadingState } from "@pstdio/ui";
import { type ComponentType, createElement, useEffect, useState } from "react";

// A suspended import can wait behind a stream of unrelated updates before even starting
// the view query. Keep the split bundle, but publish its arrival as a normal update.
export const loadWorkbenchView = <Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  Fallback: ComponentType = LoadingState,
) => {
  type Result = { View: ComponentType<Props> } | { error: unknown };
  let loaded: Result | undefined;
  let pending: Promise<Result> | undefined;
  return function WorkbenchView(props: Props) {
    const [result, setResult] = useState(loaded);
    useEffect(() => {
      if (result) return;
      let active = true;
      pending ??= load().then(
        (View) => (loaded = { View }),
        (error) => {
          pending = undefined;
          return { error };
        },
      );
      void pending.then((value) => {
        if (active) setResult(value);
      });
      return () => {
        active = false;
      };
    }, [result]);
    if (!result) return createElement(Fallback);
    if ("error" in result) throw result.error;
    return createElement(result.View, props);
  };
};
