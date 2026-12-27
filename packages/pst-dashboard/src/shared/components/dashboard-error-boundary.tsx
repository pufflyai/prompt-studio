import { Button, Center } from "@chakra-ui/react";
import { AlertMessage, ErrorBoundary } from "@pstdio/ui";
import { type ErrorInfo, type ReactNode, useState } from "react";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";

interface DashboardErrorBoundaryProps {
  children: ReactNode;
  onError: (error: Error, info: ErrorInfo) => void;
  storage?: WorkbenchStorageLike;
}

/**
 * Themes the error screen only. A theme provider around the children would take over from the one in each
 * workbench, which knows the mode's default theme and the extension themes.
 */
export const DashboardErrorBoundary = (props: DashboardErrorBoundaryProps) => {
  const [error, setError] = useState<Error>();
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setError(undefined);
    setAttempt((current) => current + 1);
  };
  return (
    <ErrorBoundary
      key={attempt}
      onError={(failure, info) => {
        setError(failure);
        props.onError(failure, info);
      }}
      fallback={
        <WorkbenchThemeProvider themeStorage={props.storage}>
          <Center minH="100dvh" w="full" bg="bg" color="fg" p="md">
            {error && (
              <AlertMessage
                w="fit-content"
                maxW="full"
                status="error"
                dismissible={false}
                title="Something went wrong"
                endElement={<Button onClick={retry}>Try again</Button>}
              >
                {error.message || "An unexpected error occurred while rendering this section."}
              </AlertMessage>
            )}
          </Center>
        </WorkbenchThemeProvider>
      }
    >
      {props.children}
    </ErrorBoundary>
  );
};
