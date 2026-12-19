export const getWorkbenchFocusTarget = (root: ParentNode | null) => {
  const candidates = [
    '[contenteditable="true"]',
    "textarea",
    "input",
    "iframe",
    "[autofocus]",
    '[tabindex="0"]',
    "button",
  ];
  return candidates
    .flatMap((selector) => [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])])
    .find(
      (element) =>
        element.getClientRects().length &&
        getComputedStyle(element).visibility !== "hidden" &&
        !element.matches(':disabled,[type="hidden"]'),
    );
};
