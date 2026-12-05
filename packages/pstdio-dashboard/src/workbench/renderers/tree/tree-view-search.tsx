import { Input, InputGroup } from "@ui-sdk/react/input";
import { WorkbenchIcon } from "../../shell/shared/icon";

interface TreeViewSearchProps {
  visible: boolean;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}

export const TreeViewSearch = (props: TreeViewSearchProps) => {
  const { visible, placeholder = "Search files", value, onChange } = props;
  if (!visible) return null;

  return (
    <header className="workbench-navigation-search">
      <InputGroup className="workbench-tree-search">
        <WorkbenchIcon name="search" size={14} />
        <Input aria-label={placeholder} placeholder={placeholder} value={value} onValueChange={onChange} />
      </InputGroup>
    </header>
  );
};
