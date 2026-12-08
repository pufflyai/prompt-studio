import { DatePicker, DatePickerContent, DatePickerInput, DatePickerTrigger } from "@ui-sdk/react/date-picker";
import { CalendarDays } from "lucide-react";
import type { ComponentProps } from "react";

type DatePickerControlProps = Pick<
  ComponentProps<typeof DatePicker>,
  "disabled" | "readOnly" | "required" | "min" | "max"
> & {
  inputId: string;
  value: string | null;
  onValueChange: (value: string | null) => void;
};

export const DatePickerControl = ({ inputId, onValueChange, ...props }: DatePickerControlProps) => (
  <DatePicker
    {...props}
    onValueChange={(value) => {
      if (typeof value === "string" || value === null) onValueChange(value);
    }}
  >
    <DatePickerInput id={inputId} />
    <DatePickerTrigger>
      <CalendarDays aria-hidden="true" />
    </DatePickerTrigger>
    <DatePickerContent />
  </DatePicker>
);
