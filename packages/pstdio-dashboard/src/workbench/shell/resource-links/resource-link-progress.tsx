import { Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";

export const ResourceLinkProgress = (props: { pending: boolean; unconfirmed: boolean }) => {
  const { t: translate } = useTranslation("workbench");
  if (!props.pending && !props.unconfirmed) return null;
  return (
    <Text role="status" color="fg.muted" textStyle="sm">
      {props.unconfirmed ? translate("linkUnconfirmed") : translate("savingLinks")}
    </Text>
  );
};
