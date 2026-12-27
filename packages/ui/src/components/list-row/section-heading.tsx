import { Box, HStack, Text, useRecipe } from "@chakra-ui/react";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

/** The name of a group of rows, with a chevron after it when the group can be collapsed. */
export const SectionHeading = ({ label, icon, expanded }: { label?: string; icon?: ReactNode; expanded?: boolean }) => {
  const chevron = useRecipe({ key: "treeChevron" });
  return (
    <HStack gap="1" flex="1" minW="0">
      {icon}
      <Text textStyle="label/XS" textTransform="uppercase" color="fg.muted" letterSpacing="0.08em" truncate>
        {label}
      </Text>
      {expanded !== undefined && (
        <Box color="fg.muted" flexShrink={0}>
          <Box asChild css={chevron()} data-open={expanded}>
            <ChevronRight size={14} />
          </Box>
        </Box>
      )}
    </HStack>
  );
};
