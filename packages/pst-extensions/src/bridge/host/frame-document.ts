/**
 * Tracks the one runtime document a connection belongs to.
 *
 * A different window means the browsing context was replaced, which can happen before the runtime loads.
 * The same window can also lose the document: Chromium restores `about:blank` when the person leaves a page
 * while its frame is loading and then returns through the browser history. The runtime loads once, so any
 * later load reports a replacement.
 */
export const createFrameDocument = (window: Window | null) => {
  let loaded = false;
  return {
    window,
    replacedOnLoad(current: Window | null) {
      const replaced = loaded || current !== window;
      loaded = true;
      return replaced;
    },
  };
};
