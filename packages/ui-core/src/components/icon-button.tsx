import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import type { ComponentProps, ReactElement, ReactNode } from "react";

export const IconButtonTooltip = ({
  label,
  children,
  content = label,
  delay,
}: {
  label: string;
  children: ReactElement;
  content?: ReactNode;
  delay?: number;
}) => (
  <Tooltip type="description" delay={delay}>
    <TooltipTrigger aria-label={label} render={children} />
    <TooltipContent>{content}</TooltipContent>
  </Tooltip>
);

export type IconButtonProps = Omit<ComponentProps<typeof Button>, "title"> & {
  "aria-label": string;
  tooltip?: ReactNode;
};

export const IconButton = ({
  "aria-label": label,
  tooltip,
  focusableWhenDisabled = true,
  ...props
}: IconButtonProps) => (
  <IconButtonTooltip label={label} content={tooltip}>
    <Button {...props} focusableWhenDisabled={focusableWhenDisabled} />
  </IconButtonTooltip>
);
