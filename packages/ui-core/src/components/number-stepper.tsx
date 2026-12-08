import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input";
import { Minus, Plus } from "lucide-react";
import type { ComponentProps } from "react";
import { IconButtonTooltip } from "./icon-button";

export const NumberStepper = ({
  label,
  inputId,
  ...props
}: Omit<ComponentProps<typeof NumberInput>, "children"> & {
  label: string;
  inputId?: string;
}) => (
  <NumberInput {...props}>
    <NumberInputGroup>
      <IconButtonTooltip label={`Decrease ${label}`}>
        <NumberInputDecrement>
          <Minus aria-hidden="true" />
        </NumberInputDecrement>
      </IconButtonTooltip>
      <NumberInputControl id={inputId} aria-label={label} />
      <IconButtonTooltip label={`Increase ${label}`}>
        <NumberInputIncrement>
          <Plus aria-hidden="true" />
        </NumberInputIncrement>
      </IconButtonTooltip>
    </NumberInputGroup>
  </NumberInput>
);
