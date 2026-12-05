import { Icon } from "@chakra-ui/react";
import { Check } from "lucide-react";

export const MenuSelectionCheck = ({ selected }: { selected: boolean }) => (
  <Icon as={Check} aria-hidden="true" visibility={selected ? "visible" : "hidden"} boxSize="3.5" flexShrink={0} />
);
