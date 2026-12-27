import { Flex, Spacer } from "@chakra-ui/react";
import type { CollectionBarSlots } from "@pstdio/ui";
import { useState } from "react";
import type { RegisteredWorkbenchView } from "../model";

type Child = NonNullable<RegisteredWorkbenchView["content"]>["children"][number];

/** Whether a view places its collection's saved views or filters itself, and so has a row of its own. */
export const placesCollectionBar = (content: RegisteredWorkbenchView["content"]) =>
  Boolean(content?.children.some(({ kind }) => kind === "views" || kind === "filters"));

/** Places in the view's row of controls for its collection's saved views and filters. */
export const useCollectionBarParts = (content: RegisteredWorkbenchView["content"]) => {
  const [views, setViews] = useState<HTMLElement | null>(null);
  const [filters, setFilters] = useState<HTMLElement | null>(null);
  const places = (kind: Child["kind"]) => content?.children.some((child) => child.kind === kind);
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
  return { slots, render };
};
