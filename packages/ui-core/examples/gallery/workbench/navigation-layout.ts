export const sections = ["header", "middle", "footer"] as const;
export type NavigationSection = (typeof sections)[number];

export interface NavigationGroup {
  label: string;
  items: readonly string[];
}

export interface NavigationLayout {
  sections: Record<NavigationSection, readonly string[]>;
  groups: Record<string, NavigationGroup>;
}

export interface NavigationPosition {
  section: NavigationSection;
  parent?: string;
}

export const findPage = (layout: NavigationLayout, key: string): NavigationPosition | undefined => {
  for (const section of sections) {
    for (const item of layout.sections[section]) {
      if (item === key) return { section };
      if (layout.groups[item]?.items.includes(key)) return { section, parent: item };
    }
  }
};

export const updateOrder = (
  layout: NavigationLayout,
  { section, parent }: NavigationPosition,
  items: readonly string[],
): NavigationLayout =>
  parent
    ? { ...layout, groups: { ...layout.groups, [parent]: { ...layout.groups[parent], items } } }
    : { ...layout, sections: { ...layout.sections, [section]: items } };

export const itemsAt = (layout: NavigationLayout, { section, parent }: NavigationPosition) =>
  parent ? layout.groups[parent].items : layout.sections[section];

export const movePage = (
  layout: NavigationLayout,
  key: string,
  destination: NavigationPosition,
  anchor?: string,
  after?: boolean,
) => {
  const source = findPage(layout, key);
  if (!source || key === anchor || (destination.parent && layout.groups[key])) return layout;
  const without = updateOrder(
    layout,
    source,
    itemsAt(layout, source).filter((item) => item !== key),
  );
  const order = [...itemsAt(without, destination)];
  const index = anchor ? order.indexOf(anchor) : -1;
  order.splice(index < 0 ? order.length : index + Number(Boolean(after)), 0, key);
  return updateOrder(without, destination, order);
};
