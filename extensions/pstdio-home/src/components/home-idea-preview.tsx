import { Box, Center, Icon, Image } from "@chakra-ui/react";
import { resolveIconComponent } from "@pstdio/ui";
import { type HomeIdea, homeIdeaScreenshotUrl } from "../home-ideas";

const QuestionMark = resolveIconComponent("circle-question-mark");
// The picture leans away from the reader and fades out, so it reads as a backdrop and not as a control.
const lean = "perspective(100rem) rotateX(24deg) rotateY(-16deg) rotateZ(8deg)";
const fade = "linear-gradient(to bottom, black 70%, transparent)";

export const HomeIdeaPreview = ({ idea }: { idea: HomeIdea }) => (
  <Box
    position={{ base: "relative", lg: "sticky" }}
    top={{ lg: "xl" }}
    h={{ base: "xs", lg: "calc(100vh - 2 * var(--chakra-spacing-xl))" }}
    bg="bg.subtle"
    borderRadius="xs"
    overflow="hidden"
    animationName="fade-in"
    animationDuration="slow"
  >
    {idea.kind === "explore" ? (
      <Center role="img" aria-label="Question mark" h="full">
        <Icon as={QuestionMark} boxSize="24" color="fg.muted" aria-hidden="true" />
      </Center>
    ) : (
      (["light", "dark"] as const).map((mode) => (
        <Image
          key={mode}
          src={homeIdeaScreenshotUrl(idea.id, mode)}
          display={mode === "dark" ? { base: "none", _dark: "block" } : { base: "block", _dark: "none" }}
          alt={`${idea.title} example interface`}
          position="absolute"
          top="8%"
          insetStart="16%"
          h="full"
          minW="full"
          maxW="none"
          objectFit="cover"
          objectPosition="top left"
          transform={lean}
          maskImage={fade}
          draggable={false}
        />
      ))
    )}
  </Box>
);
