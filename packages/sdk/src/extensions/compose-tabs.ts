import { readElements } from "./components/children";
import type { TabProps, TabsProps } from "./components/elements";

/** Read the sections inside `<Tabs>` and check that each one can be addressed. */
export const readTabs = ({ default: first, children }: TabsProps, place: string) => {
  const tabs = readElements(children, ["Tab"], `Tabs of ${place}`).map(({ props }) => props as unknown as TabProps);
  if (!tabs.length) throw new Error(`Tabs of ${place} need at least one Tab`);
  const ids = new Set<string>();
  for (const { id, title } of tabs) {
    if (!id) throw new Error(`Give every Tab of ${place} an id`);
    if (ids.has(id)) throw new Error(`Two tabs of ${place} use the id "${id}"`);
    if (!title) throw new Error(`Give tab "${id}" of ${place} a title`);
    ids.add(id);
  }
  if (first !== undefined && !ids.has(first))
    throw new Error(`Tabs of ${place} open "${first}" first, but have no such Tab. Expected ${[...ids].join(", ")}`);
  return tabs;
};
