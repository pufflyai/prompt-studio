import { Check, Minus } from "lucide-react";
import { Checkbox } from "@/components/primitives/checkbox";

const stopControlPropagation = (event: { stopPropagation: () => void }) => {
  event.stopPropagation();
};

interface EditModeSelectionHeaderProps {
  checked: boolean;
  indeterminate: boolean;
  onChange: (checked: boolean) => void;
}

export const EditModeSelectionHeader = (props: EditModeSelectionHeaderProps) => {
  const { checked, indeterminate, onChange } = props;
  const Indicator = indeterminate ? Minus : Check;

  return (
    <Checkbox
      checked={checked || (indeterminate ? "indeterminate" : false)}
      aria-label="Select all"
      icon={<Indicator size={12} strokeWidth={3} aria-hidden />}
      onClick={stopControlPropagation}
      onCheckedChange={(details) => onChange(details.checked === true)}
    />
  );
};

interface EditModeSelectionCellProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export const EditModeSelectionCell = (props: EditModeSelectionCellProps) => {
  const { checked, onChange } = props;

  return (
    <td data-column-id="rowSelection" className="pstdio-edit-table-cell pstdio-edit-table-cell-centered">
      <Checkbox
        checked={checked}
        aria-label="Select row"
        icon={<Check size={12} strokeWidth={3} aria-hidden />}
        onClick={stopControlPropagation}
        onCheckedChange={(details) => onChange(details.checked === true)}
      />
    </td>
  );
};
