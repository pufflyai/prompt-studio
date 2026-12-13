import { Button } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage, ReadErrorRecovery } from "@pstdio/ui";
import { useTranslation } from "react-i18next";

interface RendererReadNoticeProps {
  error: string;
  initial?: boolean;
  retry(): void;
}

export const RendererReadNotice = (props: RendererReadNoticeProps) => {
  const { t: translate } = useTranslation("workbench");
  const { error, retry, initial } = props;
  if (initial) return <ReadErrorRecovery error={error} title={translate("viewLoadFailed")} retry={retry} />;
  return (
    <ActionErrorSlot>
      <AlertMessage
        compact
        status="error"
        title={translate("viewLoadFailed")}
        endElement={<Button onClick={retry}>{translate("retry")}</Button>}
      >
        {error}
      </AlertMessage>
    </ActionErrorSlot>
  );
};
