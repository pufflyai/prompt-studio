import { MenuTrigger } from "@ui-sdk/react/menu";
import { type ComponentProps, cloneElement, isValidElement, type ReactNode } from "react";
import { Tooltip, type TooltipProps } from "@/components/primitives/tooltip";
import { TriggerTooltip } from "./trigger-tooltip";

export const SearchableMenuTrigger = ({ trigger, open }: { trigger: ReactNode; open?: boolean }) => {
  const explicitTooltip = isValidElement<TooltipProps>(trigger) && trigger.type === Tooltip ? trigger : null;
  const triggerContent = explicitTooltip?.props.children ?? trigger;
  const menuTrigger = isValidElement<Pick<ComponentProps<typeof MenuTrigger>, "disabled" | "focusableWhenDisabled">>(
    triggerContent,
  ) ? (
    <MenuTrigger
      render={triggerContent}
      disabled={triggerContent.props.disabled}
      focusableWhenDisabled={triggerContent.props.focusableWhenDisabled}
    />
  ) : (
    <MenuTrigger>{triggerContent}</MenuTrigger>
  );
  return explicitTooltip ? (
    cloneElement(explicitTooltip, { disabled: explicitTooltip.props.disabled || open, children: menuTrigger })
  ) : (
    <TriggerTooltip disabled={Boolean(open)}>{menuTrigger}</TriggerTooltip>
  );
};
