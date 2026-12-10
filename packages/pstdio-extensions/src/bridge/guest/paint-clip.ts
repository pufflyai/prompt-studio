/** Intersect nested scroll/overflow viewports before retaining visible presentation. */
export const visiblePaintClip = (node: HTMLElement, width: number, height: number) => {
  const clip = { left: 0, top: 0, right: width, bottom: height };
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const bounds = parent.getBoundingClientRect();
    if (["hidden", "scroll", "auto", "clip"].includes(style.overflowX)) {
      clip.left = Math.max(clip.left, bounds.left);
      clip.right = Math.min(clip.right, bounds.right);
    }
    if (["hidden", "scroll", "auto", "clip"].includes(style.overflowY)) {
      clip.top = Math.max(clip.top, bounds.top);
      clip.bottom = Math.min(clip.bottom, bounds.bottom);
    }
  }
  return clip;
};
