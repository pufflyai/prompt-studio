import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, ChevronDown, LoaderCircle } from "lucide-react";
import { useUiPortalContainer } from "@/utils/ui-scope";
import "./kanban-create.css";

interface KanbanCreateSubmitProps {
  label: string;
  withoutOpeningLabel?: string;
  openCreatedRow: boolean;
  onChoose: (openCreatedRow: boolean) => void;
  onSubmit: () => void;
  disabled: boolean;
  submitting: boolean;
}

export function KanbanCreateSubmit(props: KanbanCreateSubmitProps) {
  const { label, withoutOpeningLabel, openCreatedRow, onChoose, onSubmit, disabled, submitting } = props;
  const container = useUiPortalContainer();
  const selectedLabel = !openCreatedRow && withoutOpeningLabel ? withoutOpeningLabel : label;
  return (
    <Menu container={container}>
      <div className="pstdio-kanban-create-buttons" data-split={Boolean(withoutOpeningLabel) || undefined}>
        <Button
          data-size="sm"
          data-variant="solid"
          disabled={disabled || submitting}
          aria-busy={submitting}
          onClick={onSubmit}
        >
          {submitting ? <LoaderCircle size={14} className="pstdio-kanban-create-spinner" aria-hidden /> : null}
          {selectedLabel}
        </Button>
        {withoutOpeningLabel ? (
          <MenuTrigger
            render={
              <Button
                data-size="sm"
                data-variant="solid"
                aria-label={withoutOpeningLabel}
                disabled={disabled || submitting}
              >
                <ChevronDown size={14} aria-hidden />
              </Button>
            }
          />
        ) : null}
      </div>
      {withoutOpeningLabel ? (
        <MenuContent className="pstdio-resource-menu" side="top" align="end">
          <MenuRadioGroup
            value={openCreatedRow ? "open" : "stay"}
            onValueChange={(value) => onChoose(value === "open")}
          >
            <MenuRadioItem value="open" closeOnSelect>
              {label}
              <MenuItemIndicator>
                <Check size={14} aria-hidden />
              </MenuItemIndicator>
            </MenuRadioItem>
            <MenuRadioItem value="stay" closeOnSelect>
              {withoutOpeningLabel}
              <MenuItemIndicator>
                <Check size={14} aria-hidden />
              </MenuItemIndicator>
            </MenuRadioItem>
          </MenuRadioGroup>
        </MenuContent>
      ) : null}
    </Menu>
  );
}
