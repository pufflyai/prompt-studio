import { Avatar, HStack, Stack, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { useCloudContext } from "./cloud-context";

interface UserEditorProps {
  name: string;
  handle?: string;
  current?: boolean;
  children?: ReactNode;
}

/** User value and its actions for the shared parameter editor's property slot. */
export const UserEditor = ({ name, handle, current, children }: UserEditorProps) => {
  const { t } = useCloudContext();
  return (
    <HStack gap="md" minW="0" justify="space-between">
      <HStack gap="sm" minW="0">
        <Avatar.Root size="sm">
          <Avatar.Fallback name={name} />
        </Avatar.Root>
        <Stack gap="0" minW="0">
          <Text textStyle="label/M/medium" truncate>
            {name}
            {current ? t("members.you", " (you)") : ""}
          </Text>
          {handle && (
            <Text color="fg.muted" textStyle="label/S/regular" truncate>
              @{handle}
            </Text>
          )}
        </Stack>
      </HStack>
      {children}
    </HStack>
  );
};
