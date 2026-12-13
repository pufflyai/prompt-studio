import { Text } from "@chakra-ui/react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";

export const ResourceLinkProgress = (props: { pending: boolean; unconfirmed: boolean }) => {
  const { t: translate } = useWorkbenchTranslation();
  if (!props.pending && !props.unconfirmed) return null;
  return (
    <Text role="status" color="fg.muted" textStyle="sm">
      {props.unconfirmed ? translate("linkUnconfirmed") : translate("savingLinks")}
    </Text>
  );
};
