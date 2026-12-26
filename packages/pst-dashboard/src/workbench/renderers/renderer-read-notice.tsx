import { Button } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage, ReadErrorRecovery } from "@pstdio/ui";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";

interface RendererReadNoticeProps {
  error: string;
  initial?: boolean;
  retry(): void;
}

export const RendererReadNotice = (props: RendererReadNoticeProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { error, retry, initial } = props;
  if (initial)
    return (
      <ReadErrorRecovery
        error={error}
        title={translate("viewLoadFailed")}
        retry={retry}
        retryLabel={translate("retry")}
      />
    );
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
