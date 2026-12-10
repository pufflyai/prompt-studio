import { useRef } from "react";
import type { WebviewPaintSnapshot } from "../contract";
import type { ExtensionFrameProps } from "./extension-frame";

let nextCaptureGeneration = 0;

/** A capture belongs to the props it painted, even when the iframe connection stays alive. */
export const createFramePaintOwner = () => {
  let key = "";
  let generation = "";
  let callback: ExtensionFrameProps["onPaintSnapshot"];
  return {
    update(nextKey: string, next: ExtensionFrameProps["onPaintSnapshot"]) {
      if (nextKey !== key) {
        key = nextKey;
        generation = String(++nextCaptureGeneration);
      }
      callback = next;
    },
    generation: () => generation,
    receive(snapshot: WebviewPaintSnapshot) {
      if (snapshot?.generation === generation) callback?.(snapshot);
    },
  };
};
export const useFramePaint = (props: ExtensionFrameProps) => {
  const { view, props: host, theme } = props;
  const state = useRef(createFramePaintOwner());
  const key = JSON.stringify([
    view.webview.moduleUrl,
    host.projectId,
    host.resource,
    host.pageParams,
    host.queryScope,
    host.locale,
    theme,
  ]);
  state.current.update(key, props.onPaintSnapshot);
  return state.current;
};
