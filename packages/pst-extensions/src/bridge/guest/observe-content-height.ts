/** Keep the guest's content height independent of the iframe viewport. */
export const observeContentHeight = (
  mount: HTMLElement,
  report: (height: number) => void,
  sizing: "content-height" | "bounded-height",
  reportWidth?: (width: number) => void,
) => {
  mount.style.height = "auto";
  let previous = -1;
  let previousWidth = -1;
  const measure = () => {
    // A popover can request a wider host. Never feed its viewport width back into layout.
    if (sizing === "bounded-height" && reportWidth) {
      const minWidth = /^\d+(?:\.\d+)?(?:px|rem)$/.test(mount.style.minWidth)
        ? mount.ownerDocument.defaultView?.getComputedStyle(mount).minWidth
        : undefined;
      const width = minWidth?.endsWith("px") ? Math.ceil(Number.parseFloat(minWidth)) : 0;
      if (width !== previousWidth) {
        previousWidth = width;
        reportWidth(width);
      }
    }
    const height = Math.ceil(mount.getBoundingClientRect().height);
    if (height === previous) return;
    previous = height;
    report(height);
  };
  const resize = new ResizeObserver(measure);
  // Clipped frames can defer resize delivery. DOM changes must still reveal newly mounted content.
  resize.observe(mount);
  if (sizing === "content-height") return () => resize.disconnect();
  const mutations = new MutationObserver(measure);
  mutations.observe(mount, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "hidden"] });
  return () => {
    resize.disconnect();
    mutations.disconnect();
  };
};
