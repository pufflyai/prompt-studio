import { Box, Stack } from "@chakra-ui/react";
import { Breadcrumb, type BreadcrumbItem, ScrollArea } from "@pstdio/ui";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { AdaptiveTabs } from "./adaptive-tabs";
import { type DecisionView, views } from "./decisions";

interface Props {
  view: DecisionView;
  open: (view: string) => void;
  crumbs: BreadcrumbItem[];
  demo?: boolean;
  children: ReactNode;
}
export function useWidth() {
  const node = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width));
    observer.observe(node.current!);
    return () => observer.disconnect();
  }, []);
  return { node, width };
}
export function DecisionShell({ view, open, crumbs, demo, children }: Props) {
  return (
    <Stack minH="0" minW="0" flex="1" gap="0">
      {demo && (
        <Box px="md" py="xs">
          <AdaptiveTabs labels={views} name="Decision views" current={view} select={open} />
        </Box>
      )}
      {crumbs.length === 0 ? (
        children
      ) : (
        <Stack flex="1" minH="0" gap="md">
          {demo && (
            <Stack w="full" px="md" pt="sm">
              <Breadcrumb items={[{ title: view, onClick: () => open(view) }, ...crumbs]} />
            </Stack>
          )}
          <ScrollArea
            key={JSON.stringify([view, ...crumbs.map((c) => c.title)])}
            flex="1"
            minH="0"
            contentProps={{ w: "full", minW: "0" }}
          >
            <Stack gap="md" minW="0" px="md" py="lg" w="full" maxW="4xl" mx="auto">
              {children}
            </Stack>
          </ScrollArea>
        </Stack>
      )}
    </Stack>
  );
}
