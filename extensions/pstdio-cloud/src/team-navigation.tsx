import { HStack, Stack, Tabs } from "@chakra-ui/react";
import { ParamEditor } from "@pstdio/ui/param-editor";
import type { ReactNode } from "react";
import { useCloudContext } from "./cloud-context";

export type TeamTab = "members" | "managed" | "projects";

export const TeamNavigation = (props: { selection: ReactNode; actions?: ReactNode }) => {
  const { selection, actions } = props;
  const { t } = useCloudContext();
  return (
    <Stack gap="sm">
      <ParamEditor
        params={[
          {
            id: "team",
            type: "property",
            name: t("teams.selected", "Team"),
            value: (
              <HStack gap="xs" flexWrap="wrap">
                {selection}
                {actions}
              </HStack>
            ),
          },
        ]}
      />
      <Tabs.List>
        <Tabs.Trigger value="members">{t("members.title", "Members")}</Tabs.Trigger>
        <Tabs.Trigger value="managed">{t("managed.title", "Managed extensions")}</Tabs.Trigger>
        <Tabs.Trigger value="projects">{t("projects.title", "Projects")}</Tabs.Trigger>
      </Tabs.List>
    </Stack>
  );
};
