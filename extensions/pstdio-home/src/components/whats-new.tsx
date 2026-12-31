import { Box, Flex, Image, SimpleGrid, Stack, Text } from "@chakra-ui/react";

export interface CoreRelease {
  version: string;
  features: { title: string; description?: string; image?: string }[];
}

export function WhatsNew({ release }: { release: CoreRelease }) {
  return (
    <Stack as="section" aria-label="What’s new" borderTop="subtle" pt="lg" gap="md">
      <Flex align="baseline" gap="sm" wrap="wrap">
        <Text as="h2" textStyle="heading/S">
          What’s new
        </Text>
        <Text textStyle="label/S/regular" color="fg.muted">
          Prompt Studio {release.version}
        </Text>
      </Flex>
      <SimpleGrid columns={{ base: 1, md: 2 }} gap="lg">
        {release.features.map((feature) => (
          <Stack key={feature.title} gap="xs">
            {feature.image && (
              <Box borderWidth="1px" borderColor="border" bg="bg.subtle" rounded="md" p="xs" mb="xs">
                <Image src={feature.image} alt={feature.title} w="full" rounded="sm" />
              </Box>
            )}
            <Text as="h3" textStyle="label/M/medium">
              {feature.title}
            </Text>
            {feature.description && (
              <Text textStyle="paragraph/S/regular" color="fg.muted">
                {feature.description}
              </Text>
            )}
          </Stack>
        ))}
      </SimpleGrid>
    </Stack>
  );
}
