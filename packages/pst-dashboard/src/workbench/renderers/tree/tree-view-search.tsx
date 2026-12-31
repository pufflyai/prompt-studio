import { Input, InputGroup } from "@chakra-ui/react";
import { Header, useBarBorder } from "@pstdio/ui";
import { ViewSearchField } from "@pstdio/ui/collection-view";
import { createPortal } from "react-dom";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { useControlSlot } from "../../shell/header/control-slot";
import { WorkbenchIcon } from "../../shell/shared/icon";

interface TreeViewSearchProps {
  instanceId?: string;
  workspace?: boolean;
  visible: boolean;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}

export const TreeViewSearch = (props: TreeViewSearchProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { visible, placeholder = translate("searchFiles"), value, onChange } = props;
  const border = useBarBorder();
  const slot = useControlSlot(`file-search:${props.instanceId}`);
  if (!visible) return null;

  if (!props.workspace)
    return (
      <Header variant="narrow" flexShrink={0} {...border}>
        <InputGroup startElement={<WorkbenchIcon name="search" size={14} />} width="full">
          <Input
            size="sm"
            variant="borderless"
            aria-label={placeholder}
            placeholder={placeholder}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        </InputGroup>
      </Header>
    );
  const controls = <ViewSearchField label={placeholder} value={value} onValueChange={onChange} />;
  return slot ? (
    createPortal(controls, slot)
  ) : (
    <Header variant="narrow" flexShrink={0} {...border}>
      {controls}
    </Header>
  );
};
