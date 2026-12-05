import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import type { ComponentProps, ReactElement } from "react";

export const IconButtonTooltip = ({
  label,
  children,
  delay,
}: {
  label: string;
  children: ReactElement;
  delay?: number;
}) => (
  <Tooltip type="description" delay={delay}>
    <TooltipTrigger aria-label={label} render={children} />
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

export type IconButtonProps = Omit<ComponentProps<typeof Button>, "title"> & {
  "aria-label": string;
};

export const IconButton = ({ "aria-label": label, focusableWhenDisabled = true, ...props }: IconButtonProps) => (
  <IconButtonTooltip label={label}>
    <Button {...props} focusableWhenDisabled={focusableWhenDisabled} />
  </IconButtonTooltip>
);
