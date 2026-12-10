import { Button, Center } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { useEffect, useRef, useState } from "react";
import type { Root } from "react-dom/client";
import { WorkbenchThemeProvider } from "@/workbench/public/react";

export const DashboardLoginRecovery = ({ retry }: { retry: () => Promise<void> }) => {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <Center minH="100dvh" w="full" bg="bg">
      <EmptyState
        role="alert"
        title="The previous view couldn’t finish saving"
        description={
          failed
            ? "Saving is still blocked. Reconnecting remains paused."
            : "Reconnecting is paused. Retry to finish saving the previous view."
        }
      >
        <Button
          ref={button}
          loading={pending}
          onClick={async () => {
            setPending(true);
            try {
              await retry();
            } catch {
              setFailed(true);
            } finally {
              setPending(false);
            }
          }}
        >
          Retry
        </Button>
      </EmptyState>
    </Center>
  );
};

export const recoverDashboardLogin = (root: Root, retry: () => Promise<void>) =>
  new Promise<void>((resolve) => {
    root.render(
      <WorkbenchThemeProvider>
        <DashboardLoginRecovery
          retry={async () => {
            await retry();
            resolve();
          }}
        />
      </WorkbenchThemeProvider>,
    );
  });
