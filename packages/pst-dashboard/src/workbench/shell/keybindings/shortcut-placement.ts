// Floating UI positions each hint independently. Stagger simultaneous hints
// only where their natural positions collide, without changing trigger sizes.
const groups = new WeakMap<Document, Set<HTMLElement>>();
const pending = new WeakSet<Document>();

const separate = (rect: DOMRect, placed: DOMRect[], height: number) => {
  const below = rect.bottom < height / 2;
  const neighbors = placed.filter((other) => rect.left < other.right && rect.right > other.left);
  neighbors.sort((a, b) => (below ? a.top - b.top : b.bottom - a.bottom));
  for (const other of neighbors) {
    if (rect.top < other.bottom && rect.bottom > other.top)
      rect.y = below ? other.bottom + 3 : other.top - rect.height - 3;
  }
};

const schedule = (doc: Document) => {
  if (pending.has(doc)) return;
  pending.add(doc);
  requestAnimationFrame(() => {
    pending.delete(doc);
    const elements = [...(groups.get(doc) ?? [])];
    for (const element of elements) element.style.removeProperty("translate");
    const measured = elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { element, rect, top: rect.top };
    });
    const placed: DOMRect[] = [];
    const height = doc.documentElement.clientHeight;
    for (const { rect } of measured.sort((a, b) => a.top - b.top || a.rect.left - b.rect.left)) {
      if (!rect.width || !rect.height) continue;
      separate(rect, placed, height);
      placed.push(rect);
    }
    for (const { element, rect, top } of measured) {
      if (rect.top !== top) element.style.translate = `0 ${rect.top - top}px`;
    }
  });
};

export const placeShortcut = (element: HTMLDivElement | null) => {
  if (!element) return;
  const doc = element.ownerDocument;
  const group = groups.get(doc) ?? new Set<HTMLElement>();
  groups.set(doc, group);
  group.add(element);
  const reposition = () => schedule(doc);
  const size = new ResizeObserver(reposition);
  size.observe(element);
  const position = new MutationObserver(reposition);
  if (element.parentElement) position.observe(element.parentElement, { attributes: true, attributeFilter: ["style"] });
  reposition();
  return () => {
    position.disconnect();
    size.disconnect();
    group.delete(element);
    element.style.removeProperty("translate");
    reposition();
  };
};
