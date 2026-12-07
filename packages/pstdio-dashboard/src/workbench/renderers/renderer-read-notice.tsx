import { ActionErrorSlot, AlertMessage, ReadErrorRecovery } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";

interface RendererReadNoticeProps {
  error: string;
  initial?: boolean;
  retry(): void;
}

export const RendererReadNotice = (props: RendererReadNoticeProps) => {
  const { error, retry, initial } = props;
  if (initial) return <ReadErrorRecovery error={error} title="Could not load this view" retry={retry} />;
  return (
    <ActionErrorSlot>
      <AlertMessage
        compact
        status="error"
        title="Could not load this view"
        endElement={<SdkButton onClick={retry}>Retry</SdkButton>}
      >
        {error}
      </AlertMessage>
    </ActionErrorSlot>
  );
};
