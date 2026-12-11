import { HStack, Text } from "@chakra-ui/react";
import { ExampleIcon } from "../icon";
import { BackToProject } from "./back-to-project";

export const KilnNav = () => (
  <HStack h="full" px="xs" gap="xs">
    <BackToProject />
    <ExampleIcon name="Aperture" size={16} />
    <Text fontWeight="bold">Kiln</Text>
    <Text ms="auto" pe="xs">
      Still life.scene
    </Text>
  </HStack>
);
