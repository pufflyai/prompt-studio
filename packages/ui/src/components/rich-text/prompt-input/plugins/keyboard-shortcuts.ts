import { getShortcutPlatform } from "@/utils/shortcut-platform";

type KeyDownLikeEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

export const shouldSubmitOnEnter = (event: KeyDownLikeEvent) => {
  if (event.key !== "Enter") return false;

  return !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
};

export const shouldRecallPrevious = (event: KeyDownLikeEvent) =>
  event.key === "ArrowUp" && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;

export const shouldRecallNext = (event: KeyDownLikeEvent) =>
  event.key === "ArrowDown" && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;

export const shouldAcceptSuggestion = (event: KeyDownLikeEvent) =>
  event.key === " " && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;

export const shouldSubmitDirectly = (event: KeyDownLikeEvent & { isComposing: boolean }) => {
  if (event.key !== "Enter" || event.shiftKey || event.altKey || event.isComposing) return false;
  return getShortcutPlatform() === "mac" ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
};
