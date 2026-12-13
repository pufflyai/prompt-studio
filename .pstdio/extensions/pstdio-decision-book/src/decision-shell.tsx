import { Box, HStack, Stack, Text } from "@chakra-ui/react";
import { Breadcrumb, type BreadcrumbItem, ScrollArea } from "@pstdio/ui";
import { BookOpen } from "lucide-react";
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
      <Box borderBottomWidth="1px" borderColor="border.subtle">
        <Stack gap="sm" px="md" py="xs">
          {demo && (
            <HStack justify="space-between">
              <HStack gap="sm">
                <Box color="purple.fg">
                  <BookOpen size={20} />
                </Box>
                <Text textStyle="heading/S">Decision Book</Text>
              </HStack>

              <Text textStyle="label/S/regular" color="fg.muted">
                Demo
              </Text>
            </HStack>
          )}
          <AdaptiveTabs labels={views} name="Decision views" current={view} select={open} />
        </Stack>
      </Box>
      {crumbs.length === 0 ? (
        children
      ) : (
        <Stack flex="1" minH="0" gap="md">
          {crumbs.length > 0 && (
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
            <Stack gap="md" minW="0" px="md" pb="lg" w="full" maxW="4xl" mx="auto">
              {children}
            </Stack>
          </ScrollArea>
        </Stack>
      )}
    </Stack>
  );
}
