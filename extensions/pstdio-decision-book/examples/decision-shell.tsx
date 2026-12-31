import { Box, Stack } from "@chakra-ui/react";
import { Breadcrumb } from "@pstdio/ui";

import type { ShellProps } from "../src/decision-board";
import { AdaptiveTabs } from "./adaptive-tabs";
import { views } from "../src/decisions";

export function DecisionShell({ view, open, crumbs, children }: ShellProps) {
  return (
    <Stack minH="0" minW="0" flex="1" gap="0">
      <Box px="sm" py="0">
        <AdaptiveTabs
          labels={views}
          name="Decision views"
          current={view}
          select={open}
        />
      </Box>
      {crumbs.length === 0 ? (
        children
      ) : (
        <Stack flex="1" minH="0" gap="md">
          <Stack w="full" px="md" pt="sm">
            <Breadcrumb
              items={[{ title: view, onClick: () => open(view) }, ...crumbs]}
            />
          </Stack>
          {children}
        </Stack>
      )}
    </Stack>
  );
}
