import { HStack, Stack, Tabs } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { useCloudContext } from "./cloud-context";

export type TeamTab = "members" | "managed" | "projects";

export const TeamNavigation = (props: { selection: ReactNode; actions?: ReactNode }) => {
  const { selection, actions } = props;
  const { t } = useCloudContext();
  return (
    <Stack gap="sm">
      <HStack justify="space-between" flexWrap="wrap">
        {selection}
        {actions}
      </HStack>
      <Tabs.List>
        <Tabs.Trigger value="members">{t("members.title", "Members")}</Tabs.Trigger>
        <Tabs.Trigger value="managed">{t("managed.title", "Managed extensions")}</Tabs.Trigger>
        <Tabs.Trigger value="projects">{t("projects.title", "Projects")}</Tabs.Trigger>
      </Tabs.List>
    </Stack>
  );
};
