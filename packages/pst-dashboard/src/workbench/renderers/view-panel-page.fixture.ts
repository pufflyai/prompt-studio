const names = ["window", "document"] as const;

/** Gives an open panel's resize handle a page to listen on in tests without a DOM. Returns the restore call. */
export const installViewPanelPage = () => {
  const originals = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const page = Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, clearTimeout, setTimeout });
  Object.assign(page, {
    defaultView: page,
    HTMLElement: class {
      focus() {}
    },
    querySelector: () => ({}),
    getElementById: () => null,
  });
  for (const name of names)
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: page });
  return () => {
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
};
