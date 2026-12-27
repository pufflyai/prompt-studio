export const getWorkbenchFocusTarget = (root: ParentNode | null) => {
  const candidates = [
    '[contenteditable="true"]',
    "textarea",
    "input",
    "iframe",
    "[autofocus]",
    '[tabindex="0"]',
    // A view's actions stand beside its content, which may still be loading.
    "button:not([data-view-action])",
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
