import { Stack } from "@chakra-ui/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { resolveHarnessIcons } from "./catalog";
import { createSetupView, type SetupClient } from "./create-view";
import { Onboarding, OnboardingLoadError } from "./onboarding";
import { SetupLoading } from "./setup-loading";

const Setup = ({ client }: { client: SetupClient }) => {
  const start = useQuery({
    queryKey: ["setup-start"],
    queryFn: () => client.commands.update({ request: { step: "start" } }),
    staleTime: Infinity,
    retry: false,
  });
  const query = useQuery({
    queryKey: ["setup"],
    enabled: start.isSuccess,
    queryFn: () => client.commands.read(),
    refetchInterval: (current) => (current.state.data?.detectionPending ? 500 : false),
  });
  const close = () => {
    void client.placement.close();
  };
  const skip = useMutation({
    mutationFn: () => client.commands.update({ request: { step: "skip" } }),
    onSuccess: close,
  });
  const dismiss = () => {
    if (!skip.isPending) skip.mutate();
  };
  let content = <SetupLoading onSkip={dismiss} />;
  const error = skip.error ?? start.error ?? query.error;
  if (error)
    content = (
      <OnboardingLoadError
        error={error}
        onRetry={async () => {
          skip.reset();
          if (start.error) await start.refetch();
          else await query.refetch();
        }}
        onSkip={dismiss}
      />
    );
  if (query.data && !skip.isPending && !skip.error)
    content = (
      <Onboarding
        info={query.data.info}
        detectionPending={query.data.detectionPending}
        harnessIcons={resolveHarnessIcons(query.data.inventory)}
        extensionInventory={query.data.inventory}
        update={(request) => client.commands.update({ request })}
        onComplete={close}
      />
    );
  return (
    <Stack h="full" minH="0" gap="0">
      {content}
    </Stack>
  );
};
export default createSetupView(Setup);
