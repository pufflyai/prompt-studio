import { Button } from "@ui-sdk/react/button";
import type { ComponentProps, ReactNode } from "react";
import { Tooltip } from "@/components/primitives/tooltip";

interface ActionIconButtonProps extends ComponentProps<typeof Button> {
  tooltip: ReactNode;
}

export const ActionIconButton = (props: ActionIconButtonProps) => {
  const { tooltip, ...buttonProps } = props;
  return (
    <Tooltip content={tooltip}>
      <Button data-variant="ghost" data-size="2xs" {...buttonProps} />
    </Tooltip>
  );
};
