import { Menu, MenuContent, MenuItem } from "@ui-sdk/react/menu";
import { Plus, ShieldCheck } from "lucide-react";
import type { CreateContext } from "./ticket-form";
export interface BackgroundContext extends CreateContext {
  x: number;
  y: number;
}
interface BackgroundMenuProps {
  context: BackgroundContext;
  onCreate: (kind: "ticket" | "gate", context: CreateContext) => void;
  onClose: () => void;
}
export function BackgroundMenu(props: BackgroundMenuProps) {
  const { context, onCreate, onClose } = props;
  return (
    <Menu open onOpenChange={(open) => !open && onClose()}>
      <MenuContent
        anchor={{ x: context.x, y: context.y }}
        side="bottom"
        align="start"
        sideOffset={0}
        aria-label="Timeline actions"
      >
        <MenuItem value="ticket" onSelect={() => onCreate("ticket", context)}>
          <Plus aria-hidden="true" />
          Create ticket
        </MenuItem>
        <MenuItem value="gate" onSelect={() => onCreate("gate", context)}>
          <ShieldCheck aria-hidden="true" />
          Add agent gate
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
