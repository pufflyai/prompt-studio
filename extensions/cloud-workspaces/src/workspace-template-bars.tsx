import { Box, Flex, Stack, Text } from "@chakra-ui/react";
import { EmptyState, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import type { MonitoringSummary } from "./workspace-monitoring-client";
import { monitoringFormat, type Translate } from "./workspace-monitoring-ui";

interface WorkspaceTemplateBarsProps {
  rows: MonitoringSummary["runningByTemplate"];
  locale: string;
  t: Translate;
}

export function WorkspaceTemplateBars({ rows, locale, t }: WorkspaceTemplateBarsProps) {
  const format = monitoringFormat(locale, t);
  const max = rows?.[0]?.count ?? 1;
  return (
    <SimpleCard minW="0">
      <SimpleCardBody>
        <Stack gap="sm">
          <Text as="h2" textStyle="heading/S">
            {t("cloud-workspaces.monitoring-template-title", "Running workspaces by template")}
          </Text>
          {rows === null && (
            <EmptyState
              title={t(
                "cloud-workspaces.monitoring-template-unavailable",
                "The controller did not report template counts.",
              )}
            />
          )}
          {rows?.length === 0 && (
            <EmptyState title={t("cloud-workspaces.monitoring-none-running", "No workspaces are running.")} />
          )}
          {!!rows?.length && (
            <Stack as="ul" gap="sm" listStyle="none" m="0" p="0">
              {rows.map(({ template, count }) => (
                <Stack as="li" key={template} gap="xs">
                  <Flex justify="space-between" gap="sm" textStyle="label/S/regular">
                    <Text overflowWrap="anywhere">{template}</Text>
                    <Text flexShrink={0} fontVariantNumeric="tabular-nums">
                      {format.number.format(count)}
                    </Text>
                  </Flex>
                  <Box aria-hidden="true" h="2" bg="bg.muted" rounded="xs">
                    <Box h="full" w={`${(count / max) * 100}%`} bg="vis.categorical.1" rounded="xs" />
                  </Box>
                </Stack>
              ))}
            </Stack>
          )}
        </Stack>
      </SimpleCardBody>
    </SimpleCard>
  );
}
