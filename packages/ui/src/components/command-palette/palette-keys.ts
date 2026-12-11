import { getRovingTarget, ROVING_PAGE_SIZE } from "@/utils/roving-focus";

/** Keys the search field leaves to the result list. Home, End and typing stay with the text. */
const listKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown"]);

/**
 * The highlighted entry after a key in the search field, like a UI SDK listbox with virtual focus: Up and Down wrap,
 * PageUp and PageDown move ten entries and stop at the ends.
 */
export const paletteHighlightTarget = (key: string, index: number, count: number) => {
  if (!listKeys.has(key)) return undefined;
  // A list key never reaches the text field, even when the highlight cannot move.
  return (
    getRovingTarget({ key, index, count, orientation: "vertical", loop: true, pageSize: ROVING_PAGE_SIZE }) ?? index
  );
};
