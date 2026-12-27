import { Stack, Text } from "@chakra-ui/react";
import { ErrorBoundary } from "@pstdio/ui";
import { createElement, type FunctionComponent, lazy } from "react";
import { useWorkbenchTranslation } from "../use-workbench-translation";

const PanelFailure = () => {
  const { t } = useWorkbenchTranslation();
  return (
    <Stack role="alert" align="center">
      <Text>{t("viewLoadFailed")}</Text>
      <Text>{t("viewLoadRecovery")}</Text>
    </Stack>
  );
};

// Browsers can cache a failed module URL until reload. Keep the error local so
// people can finish and save their other work before reloading the application.
export const createLazyPanel = <Props extends object>(
  load: () => Promise<{ default: FunctionComponent<Props> }>,
  onError?: (error: Error) => void,
) => {
  const Panel = lazy(load);
  return function LazyPanel(props: Props) {
    return (
      <ErrorBoundary onError={onError} fallback={<PanelFailure />}>
        {createElement(Panel, props)}
      </ErrorBoundary>
    );
  };
};
