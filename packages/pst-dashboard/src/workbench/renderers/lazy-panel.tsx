import { Stack, Text } from "@chakra-ui/react";
import { ErrorBoundary } from "@pstdio/ui";
import { createElement, type FunctionComponent, lazy, useContext, useState } from "react";
import { ClientErrorContext } from "../client-error-context";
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
  let loaded: FunctionComponent<Props> | undefined;
  const Panel = lazy(load);
  // Defined here because the React Compiler moves an inline initializer out of reach of `loaded`.
  const currentPanel = () => loaded ?? Panel;
  const LazyPanel = (props: Props) => {
    const report = useContext(ClientErrorContext);
    // React keeps any fallback up for 300 ms, so a preloaded panel must not suspend. The choice is
    // fixed per mount: switching later would remount the panel.
    const [Content] = useState(currentPanel);
    return (
      <ErrorBoundary onError={onError ?? ((error) => report(error))} fallback={<PanelFailure />}>
        {createElement(Content, props)}
      </ErrorBoundary>
    );
  };
  // A failed preload is not reported. Opening the panel loads it again and shows the error there.
  const preload = () =>
    load().then(
      (module) => {
        loaded = module.default;
      },
      () => {},
    );
  return Object.assign(LazyPanel, { preload });
};
