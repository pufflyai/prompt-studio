import { Button, Flex, Text } from "@chakra-ui/react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";

export const FileRendererErrorNotice = (props: { message: string; onRetry?: () => void }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { message, onRetry } = props;
  return (
    <Flex flex="none" layerStyle="documentNotice" alignItems="center" gap="sm" wrap="wrap">
      <Text color="fg.muted" textStyle="label/S/regular">
        {message}
      </Text>
      {onRetry ? (
        <Button size="2xs" variant="subtle" onClick={onRetry}>
          {translate("retry")}
        </Button>
      ) : null}
    </Flex>
  );
};
