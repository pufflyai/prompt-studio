import { Flex, type FlexProps } from "@chakra-ui/react";
import type { ReactNode } from "react";

const DEFAULT_RESIZABLE_MIN_WIDTH = "20rem";

interface AttachedPanelProps extends Omit<FlexProps, "children"> {
  children?: ReactNode;
  header?: ReactNode;
  resizable?: boolean;
}

export const AttachedPanel = (props: AttachedPanelProps) => {
  const { children, header, width = "28rem", minWidth, resizable = false, ...rest } = props;
  const resolvedMinWidth = minWidth ?? (resizable ? DEFAULT_RESIZABLE_MIN_WIDTH : width);
  const resolvedWidth = resizable ? "full" : width;

  return (
    <Flex
      direction="column"
      position="relative"
      flexShrink={0}
      w={resolvedWidth}
      minW={resolvedMinWidth}
      h="100%"
      bg="bg"
      overflow="hidden"
      {...rest}
    >
      {header}
      <div className="pstdio-flex" style={{ flex: "1", minHeight: 0, flexDirection: "column" }}>
        {children}
      </div>
    </Flex>
  );
};
