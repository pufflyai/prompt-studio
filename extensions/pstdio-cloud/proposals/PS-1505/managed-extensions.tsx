import { Badge, Box, Flex, HStack, Stack, Text } from "@chakra-ui/react";
import { EmptyState, Switch } from "@pstdio/ui";
import { useState } from "react";
import { CloudIcon } from "../../src/cloud-label";
import { extensions } from "./fixtures";

// Match the Extensions page's ExtensionListRow using public components only.
export const ManagedExtensionRows = ({ owner, query }: { owner: boolean; query: string }) => {
  const [required, setRequired] = useState(["pstdio.notes", "pstdio.planner"]);
  const rows = extensions.filter((row) => row.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <Stack gap="0">
      {!!rows.length && (
        <HStack justify="flex-end" px="lg" pb="sm">
          <Text color="fg.muted" textStyle="label/S/regular">
            Required
          </Text>
        </HStack>
      )}
      {rows.map((row) => (
        <HStack
          key={row.id}
          gap="md"
          px="lg"
          py="sm"
          borderBottomWidth="1px"
          borderColor="border.subtle"
          flexWrap="wrap"
          minW="0"
          _hover={{ bg: "bg.subtle" }}
        >
          <Flex
            align="center"
            justify="center"
            boxSize="9"
            flexShrink="0"
            borderWidth="1px"
            borderColor="border.subtle"
            borderRadius="sm"
            bg="bg.subtle"
          >
            <CloudIcon name={row.icon} />
          </Flex>
          <Stack gap="0" flex="1" minW="0">
            <HStack gap="sm" minW="0">
              <Text textStyle="label/S/medium" truncate>
                {row.name}
              </Text>
              <Text textStyle="label/XS" fontFamily="mono" color="fg.subtle" flexShrink="0">
                v{row.version}
              </Text>
            </HStack>
            <Text textStyle="label/XS" color="fg.muted" truncate>
              {row.description}
            </Text>
          </Stack>
          <Badge variant="chip" size="sm" maxW="full" minW="0">
            <CloudIcon name="blocks" compact />
            <Text truncate>{row.publisher}</Text>
          </Badge>
          <Box marginLeft="auto" flexShrink="0">
            <Switch
              size="sm"
              checked={required.includes(row.id)}
              disabled={!owner}
              aria-label={`Require ${row.name} in team projects`}
              onCheckedChange={({ checked }) =>
                setRequired(checked ? [...required, row.id] : required.filter((id) => id !== row.id))
              }
            />
          </Box>
        </HStack>
      ))}
      {!rows.length && <EmptyState title="No extensions found" description="Try another extension name." />}
    </Stack>
  );
};
