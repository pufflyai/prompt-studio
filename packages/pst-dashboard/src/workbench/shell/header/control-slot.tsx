import { Flex, type FlexProps } from "@chakra-ui/react";
import { createContext, type ReactNode, useContext, useState } from "react";
import type { WorkbenchPanelRegion } from "../../model";

/** A panel's companion controls, the main page's actions and panel switches, a popover's own controls, the actions beside
 * the tabs of a view, or Main's history and location inside the app header. */
type ControlSlotName =
  | `companions:${WorkbenchPanelRegion}`
  | `file-search:${string}`
  | `file-path:${string}`
  | `view-actions:${string}`
  | "page-controls"
  | "popover-controls"
  | "app-header-history"
  | "app-header";
type Slots = Partial<Record<ControlSlotName, HTMLElement>>;

const ControlSlotContext = createContext<{
  slots: Slots;
  register(name: ControlSlotName, node: HTMLElement): () => void;
} | null>(null);

/** Lets one row of controls hold controls that another part of the workbench owns. */
export const ControlSlotProvider = ({ children }: { children: ReactNode }) => {
  const [slots, setSlots] = useState<Slots>({});
  const register = (name: ControlSlotName, node: HTMLElement) => {
    setSlots((previous) => ({ ...previous, [name]: node }));
    return () => setSlots((previous) => (previous[name] === node ? { ...previous, [name]: undefined } : previous));
  };
  return <ControlSlotContext value={{ slots, register }}>{children}</ControlSlotContext>;
};

export const useControlSlot = (name: ControlSlotName) => useContext(ControlSlotContext)?.slots[name];

const NamedControlSlot = ({ name, ...rest }: { name: ControlSlotName } & FlexProps) => {
  const register = useContext(ControlSlotContext)?.register;
  const [ref] = useState(() => (node: HTMLElement | null) => (node ? register?.(name, node) : undefined));
  if (!register) return null;
  return (
    <Flex
      ref={ref}
      data-control-slot={name}
      css={{ "&:empty": { display: "none" } }}
      align="center"
      gap="2xs"
      minW="0"
      {...rest}
    />
  );
};

/** The place for another part's controls. It takes no space while there are none. */
export const ControlSlot = (props: { name: ControlSlotName } & FlexProps) => (
  // A view that moves to another panel changes the name, and the new name needs its own registration.
  <NamedControlSlot key={props.name} {...props} />
);
