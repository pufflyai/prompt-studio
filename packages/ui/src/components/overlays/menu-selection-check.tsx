import { Check } from "lucide-react";

export const MenuSelectionCheck = ({ selected }: { selected: boolean }) => (
  <Check size={14} aria-hidden style={{ visibility: selected ? "visible" : "hidden", flexShrink: 0 }} />
);
