import { type ComponentProps, type Dispatch, type SetStateAction, useLayoutEffect } from "react";
import type { WorkbenchPanelRegion } from "../../model";
import type { MenuHeaderPosition } from "../../model/controllers/panel-menus/menu-header-settings";
import { WorkbenchHeaderActions } from "./header-actions";
import { WorkbenchHeaderContribution } from "./header-contribution";

type Props = ComponentProps<typeof WorkbenchHeaderActions> & {
  panel: WorkbenchPanelRegion;
  setPresence: Dispatch<SetStateAction<Record<string, boolean>>>;
  id: string;
  position: MenuHeaderPosition;
  compact?: boolean;
  orderKey: string;
  overflowIds: string[];
};
export const WorkbenchMenuHeaderControl = (props: Props) => {
  const { panel, id, position, setPresence, compact, orderKey, overflowIds, ...actions } = props;
  useLayoutEffect(() => {
    setPresence((current) => (current[id] ? current : { ...current, [id]: true }));
    return () =>
      setPresence((current) => {
        if (!(id in current)) return current;
        const next = { ...current };
        delete next[id];
        return next;
      });
  }, [id, setPresence]);
  const vertical = position === "left" || position === "right";
  if (id === "contribution") return <WorkbenchHeaderContribution key={orderKey} panel={panel} position={position} />;
  return (
    <WorkbenchHeaderActions
      {...actions}
      iconOnly={vertical || compact}
      itemIds={id === "overflow" ? overflowIds : [id]}
    />
  );
};
