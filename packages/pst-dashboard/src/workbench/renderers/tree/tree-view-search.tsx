import { Input, InputGroup } from "@chakra-ui/react";
import { Header, useBarBorder } from "@pstdio/ui";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { WorkbenchIcon } from "../../shell/shared/icon";

interface TreeViewSearchProps {
  visible: boolean;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}

export const TreeViewSearch = (props: TreeViewSearchProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { visible, placeholder = translate("searchFiles"), value, onChange } = props;
  const border = useBarBorder();
  if (!visible) return null;

  return (
    <Header variant="narrow" flexShrink={0} bg="bg" {...border}>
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
};
