import { Box, Collapsible, Flex, Text } from "@chakra-ui/react";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export interface ItemSectionProps extends Pick<Collapsible.RootProps, "lazyMount" | "unmountOnExit"> {
  children: ReactNode;
  title?: string;
  defaultOpen?: boolean;
  action?: ReactNode;
}

/**
 * A collapsible section wrapper with a title trigger and optional action.
 */
export const ItemSection = (props: ItemSectionProps) => {
  const { children, title, defaultOpen = true, action, lazyMount, unmountOnExit } = props;

  return (
    <Collapsible.Root defaultOpen={defaultOpen} lazyMount={lazyMount} unmountOnExit={unmountOnExit} width="full">
      <Flex>
        <Collapsible.Trigger
          _hover={{
            background: "bg.hover",
          }}
          padding="sm"
          height="2rem"
          display="flex"
          width="full"
          gap="2"
          alignItems="center"
          cursor="pointer"
          minW="0"
          focusVisibleRing="inside"
          justifyContent="space-between"
        >
          {title && (
            <Text fontWeight="600" textStyle="label/S/medium">
              {title}
            </Text>
          )}
          <Collapsible.Indicator
            aria-hidden="true"
            flexShrink="0"
            transition="transform 0.2s"
            _open={{ transform: "rotate(90deg)" }}
          >
            <ChevronRight size={16} />
          </Collapsible.Indicator>
        </Collapsible.Trigger>
        {action && (
          <Box marginLeft="auto" onClick={(e) => e.stopPropagation()}>
            {action}
          </Box>
        )}
      </Flex>
      <Collapsible.Content>{children}</Collapsible.Content>
    </Collapsible.Root>
  );
};
