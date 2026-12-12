import { HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { BackToProject } from "./back-to-project";
import { boomboxStore, isLikedFilter } from "./boombox-state";

export const BoomboxNav = () => (
  <HStack h="full" px="xs" gap="xs">
    <BackToProject />
    <ExampleIcon name="Disc3" />
    <Text fontWeight="bold">Boombox</Text>
    <Text ms="auto" pe="xs" color="fg.muted">
      Record collection
    </Text>
  </HStack>
);

const destinations = [
  { filter: "Playlist", label: "Playlist", icon: "ListMusic" },
  { filter: "Liked songs", label: "Liked songs", icon: "Heart" },
];

export const BoomboxRail = () => {
  const state = useExampleStore(boomboxStore);
  return (
    <Stack as="nav" aria-label="Library" h="full" align="center" gap="sm" py="sm" color="border.accent">
      <ExampleIcon name="Disc3" size={24} />
      {destinations.map((destination) => {
        const pressed = isLikedFilter(destination.filter) === isLikedFilter(state.filter);
        return (
          <IconButton
            key={destination.filter}
            aria-label={destination.label}
            aria-pressed={pressed}
            variant="ghost"
            size="sm"
            color={pressed ? "border.accent" : "fg"}
            onClick={() => boomboxStore.setState({ filter: destination.filter })}
          >
            <ExampleIcon name={destination.icon} />
          </IconButton>
        );
      })}
    </Stack>
  );
};
