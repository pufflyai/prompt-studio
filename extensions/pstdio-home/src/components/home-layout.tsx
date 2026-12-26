import { Heading, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { type ReactNode, useState } from "react";
import { type HomeIdea, type HomeIdeaId, homeIdeas } from "../home-ideas";
import { HomeIdeaPreview } from "./home-idea-preview";
import { HomeIdeasPanel } from "./home-ideas-panel";

interface HomeLayoutProps {
  /** What the person used last. It comes before the ideas. */
  recent: ReactNode;
  onBuild: (idea: HomeIdeaId) => Promise<void>;
}

/** Text and actions on the left, a picture of the chosen idea on the right. A narrow page puts the picture last. */
export const HomeLayout = ({ recent, onBuild }: HomeLayoutProps) => {
  const [selected, setSelected] = useState<HomeIdea>(homeIdeas[0]);
  return (
    <SimpleGrid
      columns={{ base: 1, lg: 2 }}
      gap="xl"
      p="xl"
      w="full"
      minH="100vh"
      gridAutoRows={{ base: "auto", lg: "1fr" }}
    >
      <Stack gap="xl" w="full" maxW="lg" mx="auto" my="auto" py="xl" minW="0">
        <Stack gap="sm">
          <Heading as="h1" textStyle="heading/L">
            Welcome to Prompt Studio
          </Heading>
          <Text textStyle="paragraph/L/regular" color="fg.muted">
            Turn this page into the tool you need. Pick an idea and your agent builds it here.
          </Text>
        </Stack>
        {recent}
        <HomeIdeasPanel selected={selected} onSelect={setSelected} onBuild={onBuild} />
      </Stack>
      <HomeIdeaPreview key={selected.id} idea={selected} />
    </SimpleGrid>
  );
};
