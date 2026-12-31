import { Flex, Image, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { ExtensionIcon } from "@/shared/components/extension-icon";
import { useProjectExtensions } from "@/shared/extensions/use-project-extensions";
import { curatedVersion, currentRelease } from "./core-version";
import { installedHighlights } from "./highlights";

interface ChangelogProps {
  entries: ReturnType<typeof installedHighlights>;
  version: string;
  status?: string;
}

export function Changelog({ entries, version, status }: ChangelogProps) {
  const core = currentRelease(version);
  return (
    <Stack gap="xs" borderTop="subtle" mt="xs" pt="sm" px="sm" w="72" maxW="full">
      <Text textStyle="label/M/medium">Changelog</Text>
      <Flex gap="xs" align="center">
        <Image src="/logo.svg" alt="" boxSize="5" />
        <Text textStyle="label/S/regular">Prompt Studio</Text>
        <Text textStyle="label/XS" color="fg.muted" ml="auto">
          v{core?.version ?? version}
        </Text>
      </Flex>
      {core?.notes[0] && (
        <Text textStyle="paragraph/S/regular" whiteSpace="normal" overflowWrap="anywhere">
          {core.notes[0]}
        </Text>
      )}
      {status && (
        <Text textStyle="label/XS" color="fg.muted">
          {status}
        </Text>
      )}
      {entries.length > 0 && (
        <ScrollArea maxH="60" viewportProps={{ maxH: "60", tabIndex: 0, "aria-label": "Installed extension changes" }}>
          <Stack gap="0" pr="xs">
            {entries.map((entry) => (
              <Flex key={entry.id} gap="xs" py="sm" borderTop="subtle" align="start">
                <ExtensionIcon name={entry.icon} />
                <Stack minW="0" gap="2xs" flex="1">
                  <Flex gap="xs" align="center" wrap="wrap" textStyle="label/XS" color="fg.muted">
                    <Text overflowWrap="anywhere">
                      {entry.name} {entry.version}
                    </Text>
                    {entry.date && <Text ml="auto">{entry.date}</Text>}
                  </Flex>
                  <Text textStyle="paragraph/S/regular" overflowWrap="anywhere" whiteSpace="normal">
                    {entry.summary}
                  </Text>
                </Stack>
              </Flex>
            ))}
          </Stack>
        </ScrollArea>
      )}
    </Stack>
  );
}

export function HelpChangelog({ projectId, version }: { projectId?: string; version: string }) {
  const { data, isLoading, isError } = useProjectExtensions(projectId);
  let status: string | undefined;
  if (isLoading) status = "Loading extension changes…";
  if (isError) status = "Could not load extension changes.";
  if (data && !isError && !data.extensions.some((item) => item.releaseHighlight))
    status = "No release notes for installed extensions.";
  const core = currentRelease(version);
  const notes = core?.version === curatedVersion ? core.notes.slice(0, 1) : core?.notes;
  const entries = installedHighlights(data?.extensions ?? [], notes);
  return <Changelog entries={entries} version={version} status={status} />;
}
