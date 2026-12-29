import { Flex, Spacer } from "@chakra-ui/react";
import type { CollectionBarSlots } from "@pstdio/ui";
import { useState } from "react";
import type { RegisteredWorkbenchView } from "../model";

type Child = NonNullable<RegisteredWorkbenchView["content"]>["children"][number];

/** Whether a view places its collection's saved views or filters itself, and so has a row of its own. */
export const placesCollectionBar = (content: RegisteredWorkbenchView["content"]) =>
  Boolean(content?.children.some(({ kind }) => kind === "views" || kind === "filters"));

const collections: RegisteredWorkbenchView["body"]["kind"][] = ["dataTable", "kanban", "resourceList"];

type Row = "tabs" | "own";

/** The row that a collection's bar joins, so it does not add another one: the tabs around the view, or the view's own row
 * of controls. A view that arranges its bar keeps it where it is. */
export const sharedCollectionRow = (
  view: RegisteredWorkbenchView | undefined,
  { besideTabs, inPageHeader, inPopover }: { besideTabs: boolean; inPageHeader: boolean; inPopover: boolean },
): Row | undefined => {
  if (!view || inPopover || view.presentation || placesCollectionBar(view.content)) return;
  if (!collections.includes(view.body.kind)) return;
  if (besideTabs) return "tabs";
  return view.content && !inPageHeader ? "own" : undefined;
};

const sharedParts = { tabs: ["views", "filters"], own: ["views", "spacer", "filters"] } as const;

/** Places in a row of controls for the saved views and filters of the view's collection. */
export const useCollectionBarParts = (content: RegisteredWorkbenchView["content"], row: Row | undefined) => {
  const [views, setViews] = useState<HTMLElement | null>(null);
  const [filters, setFilters] = useState<HTMLElement | null>(null);
  const places = (kind: Child["kind"]) => row || content?.children.some((child) => child.kind === kind);
  const slots: CollectionBarSlots = {
    views: places("views") ? views : undefined,
    filters: places("filters") ? filters : undefined,
  };
  const render = (kind: Child["kind"], key: string) => {
    if (kind === "spacer") return <Spacer key={key} />;
    if (kind !== "views" && kind !== "filters") return null;
    const ref = kind === "views" ? setViews : setFilters;
    return <Flex key={key} ref={ref} align="center" gap="2xs" minW="0" css={{ "&:empty": { display: "none" } }} />;
  };
  return { slots, render, shared: row ? sharedParts[row].map((kind) => render(kind, kind)) : [] };
};
