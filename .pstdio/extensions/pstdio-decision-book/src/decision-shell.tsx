import { Box, Stack } from "@chakra-ui/react";
import { Breadcrumb, type BreadcrumbItem } from "@pstdio/ui";

import type { ReactNode } from "react";
import { AdaptiveTabs } from "./adaptive-tabs";
import { type DecisionView, views } from "./decisions";

interface Props {
  view: DecisionView;
  open: (view: string) => void;
  crumbs: BreadcrumbItem[];
  demo?: boolean;
  children: ReactNode;
}
export function DecisionShell({ view, open, crumbs, demo, children }: Props) {
  return (
    <Stack minH="0" minW="0" flex="1" gap="0">
      {demo && (
        <Box px="sm" py="0">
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
          {children}
        </Stack>
      )}
    </Stack>
  );
}
