import { Box } from "@chakra-ui/react";
import { ListRow } from "@pstdio/ui";
import type { ReactNode } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { WorkbenchIcon } from "./icon";

interface NavigationReturnRowProps {
  id: string;
  label: string;
  endContent?: ReactNode;
  onActivate: () => void;
}

/** The first row of a sidebar that replaced another one. It leads back there. */
export const NavigationReturnRow = (props: NavigationReturnRowProps) => {
  const { id, label, endContent, onActivate } = props;
  const { t: translate } = useWorkbenchTranslation();
  return (
    <Box role="group" aria-label={translate("returnNavigation")} p="xs" flexShrink={0}>
      <ListRow
        id={id}
        role="button"
        label={label}
        icon={<WorkbenchIcon name="ArrowLeft" size={14} />}
        variant="compact"
        endContent={endContent}
        onActivate={onActivate}
      />
    </Box>
  );
};
