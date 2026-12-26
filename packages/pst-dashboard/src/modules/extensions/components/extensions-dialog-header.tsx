import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { CopyButton } from "@pstdio/ui";
import { ArrowLeft } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { workbenchText } from "@/i18n/workbench-text";
import type { ResourceRef } from "@/workbench/public/index";

export const ExtensionsDialogHeader = ({ children }: { children: ReactNode }) => (
  <HStack minH="12" px="lg" pr="12" gap="md" bg="bg.subtle" borderBottomWidth="1px" borderColor="border.subtle">
    <Text as="h2" textStyle="sm" fontWeight="semibold">
      {workbenchText("extensions")}
    </Text>
    {children}
  </HStack>
);

// Settings and Keyboard shortcuts temporarily unmount the detail. A new
// selection has a fresh resource, so it starts on Back again.
const returnActions = new WeakMap<ResourceRef, string>();

export const ExtensionsDetailLayout = ({
  children,
  onBack,
  resource,
  link,
}: {
  children: ReactNode;
  onBack: () => void;
  link?: string;
  resource?: ResourceRef;
}) => {
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const action = resource && returnActions.get(resource);
    const target = action && root.current?.querySelector<HTMLButtonElement>(`[data-extension-action="${action}"]`);
    (target || back.current)?.focus();
  }, [resource]);
  const title = workbenchText("extensions");
  return (
    <Stack
      ref={root}
      onClickCapture={(event) => {
        const action = (event.target as Element).closest<HTMLElement>("[data-extension-action]")?.dataset
          .extensionAction;
        if (resource && action) returnActions.set(resource, action);
      }}
      height="full"
      minH="0"
      gap="0"
    >
      <HStack minH="12" px="md" pr="12" bg="bg.subtle" borderBottomWidth="1px" borderColor="border.subtle">
        <Button
          ref={back}
          size="xs"
          variant="ghost"
          aria-label={workbenchText("backToMode", { name: title })}
          onClick={onBack}
        >
          <ArrowLeft />
          {title}
        </Button>
        {link ? (
          <CopyButton
            ms="auto"
            size="xs"
            label={workbenchText("copyLink")}
            text={() => new URL(link, window.location.origin).href}
          />
        ) : null}
      </HStack>
      <Box flex="1" minH="0">
        {children}
      </Box>
    </Stack>
  );
};
