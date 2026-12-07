import { Flex } from "@chakra-ui/react";
import { Button as SdkButton } from "@ui-sdk/react/button";

export const FileRendererErrorNotice = (props: { message: string; onRetry?: () => void }) => {
  const { message, onRetry } = props;
  return (
    <Flex
      flex="none"
      layerStyle="documentNotice"
      alignItems="center"
      justifyContent="space-between"
      gap="sm"
      wrap="wrap"
    >
      <p className="dashboard-label-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
        {message}
      </p>
      {onRetry ? (
        <SdkButton data-size="xs" data-variant="subtle" onClick={onRetry}>
          Retry
        </SdkButton>
      ) : null}
    </Flex>
  );
};
