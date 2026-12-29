import { Box, Carousel, chakra, HStack, IconButton, Image, Text } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ComponentType, useRef } from "react";
import type { Review, ScreenshotProps } from "./types";

export const ScreenshotImage = (props: ScreenshotProps & { src: string; onError?: () => void }) => {
  const { hash, label, src, onReady, onExpand, onError } = props;
  const start = useRef(0);
  const image = (
    <Image
      src={src}
      alt={label}
      onLoad={() => onReady(hash)}
      onError={onError}
      draggable={false}
      h="full"
      w="full"
      objectFit="contain"
    />
  );
  if (!onExpand) return image;
  return (
    <chakra.button
      type="button"
      aria-label={`Expand image · ${label}`}
      aria-haspopup="dialog"
      w="full"
      h="full"
      cursor="zoom-in"
      focusVisibleRing="inside"
      onPointerDown={(event) => {
        start.current = event.clientX;
      }}
      onClick={(event) => {
        // A carousel drag can finish with a click on the same image.
        if (event.detail === 0 || Math.abs(event.clientX - start.current) < 6) onExpand();
      }}
    >
      {image}
    </chakra.button>
  );
};

interface Props {
  review: Review;
  index: number;
  Screenshot: ComponentType<ScreenshotProps>;
  onReady: ScreenshotProps["onReady"];
  onSelect: (index: number) => void;
  onExpand?: () => void;
}

const ignoreLoad = () => {};

// The shared ImageViewer only opens a popover. Use its carousel primitive inline and in the full-size dialog.
export const ReviewCarousel = (props: Props) => {
  const { review, index, Screenshot, onReady, onSelect, onExpand } = props;
  const { images } = review;
  return (
    <Carousel.Root
      slideCount={images.length}
      page={index}
      onPageChange={({ page }) => onSelect(page)}
      allowMouseDrag
      gap="xs"
      h="full"
      minH="0"
      aria-label="Screenshots"
    >
      <Carousel.ItemGroup
        gridTemplateRows="minmax(0, 1fr)"
        flex="1"
        minH="0"
        gap="0"
        borderWidth="1px"
        borderColor="border.subtle"
        borderRadius="xs"
      >
        {images.map((image, i) => (
          <Carousel.Item key={`${image.hash}-${i}`} index={i} h="full" minH="0">
            {Math.abs(i - index) <= 1 && (
              <Screenshot
                key={i === index ? "current" : "adjacent"}
                {...image}
                onReady={i === index ? onReady : ignoreLoad}
                onExpand={i === index ? onExpand : undefined}
              />
            )}
          </Carousel.Item>
        ))}
      </Carousel.ItemGroup>
      <Carousel.Control justifyContent="space-between" gap="sm" minW="0">
        <Text textStyle="label/S/regular" color="fg.muted" truncate title={images[index]?.label}>
          {images[index]?.label}
        </Text>
        {images.length > 1 && (
          <HStack gap="xs" flexShrink={0}>
            <Tooltip content="Previous image">
              <Carousel.PrevTrigger asChild>
                <IconButton aria-label="Previous image" size="xs" variant="ghost">
                  <ChevronLeft />
                </IconButton>
              </Carousel.PrevTrigger>
            </Tooltip>
            <Box aria-live="polite" textStyle="label/S/regular">
              {index + 1} / {images.length}
            </Box>
            <Tooltip content="Next image">
              <Carousel.NextTrigger asChild>
                <IconButton aria-label="Next image" size="xs" variant="ghost">
                  <ChevronRight />
                </IconButton>
              </Carousel.NextTrigger>
            </Tooltip>
          </HStack>
        )}
      </Carousel.Control>
    </Carousel.Root>
  );
};
