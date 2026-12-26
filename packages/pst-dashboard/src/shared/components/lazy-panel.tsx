import { Button, Stack, Text } from "@chakra-ui/react";
import { createRetryableView } from "@pstdio/ui";
import type { FunctionComponent } from "react";
import { useTranslation } from "react-i18next";
import { reportClientError } from "@/lib/client-errors";

const PanelFailure = ({ retry }: { retry: () => void }) => {
  const { t } = useTranslation("workbench");
  return (
    <Stack role="alert" align="center">
      <Text>{t("viewLoadFailed")}</Text>
      <Button onClick={retry}>{t("retry")}</Button>
    </Stack>
  );
};

export const lazyPanel = <Props extends object>(load: () => Promise<{ default: FunctionComponent<Props> }>) =>
  createRetryableView(
    load,
    (_, retry) => <PanelFailure retry={retry} />,
    (error) => void reportClientError(error),
  );
