import { Button } from "@ui-sdk/react/button";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  CarouselViewport,
} from "@ui-sdk/react/carousel";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { isValidElement, type ReactNode, useState } from "react";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import "./image-viewer.css";

export interface ImageViewerImage {
  src: string;
  alt?: string;
}

export interface ImageViewerProps {
  images: ImageViewerImage[];
  /** Image shown first, such as the thumbnail that was clicked. */
  initialIndex?: number;
  /** The trigger, usually a thumbnail button. */
  children: ReactNode;
  placement?: "bottom-start" | "bottom" | "top" | "right-start";
}

const ImageViewerSlide = ({ image }: { image: ImageViewerImage }) => {
  const [failed, setFailed] = useState(false);
  return (
    <div className="pstdio-image-viewer-slide">
      {failed ? (
        <p className="pstdio-image-viewer-failed">
          <ImageOff size={20} aria-hidden />
          {image.alt ? `${image.alt} could not be loaded` : "Image could not be loaded"}
        </p>
      ) : (
        <img src={image.src} alt={image.alt ?? ""} draggable={false} onError={() => setFailed(true)} />
      )}
      {image.alt && !failed ? (
        <span className="pstdio-image-viewer-caption" aria-hidden>
          {image.alt}
        </span>
      ) : null}
    </div>
  );
};

const ImageViewerCarousel = ({ images, initialIndex }: { images: ImageViewerImage[]; initialIndex: number }) => (
  <Carousel aria-label="Images" defaultPage={initialIndex + 1} className="pstdio-image-viewer-carousel">
    {({ page }) => (
      <>
        <CarouselViewport>
          <CarouselContent>
            {images.map((image, index) => (
              <CarouselItem key={`${image.src}-${index}`}>
                <ImageViewerSlide image={image} />
              </CarouselItem>
            ))}
          </CarouselContent>
        </CarouselViewport>
        <div className="pstdio-image-viewer-navigation">
          <CarouselPrevious aria-label="Previous image" render={<Button data-size="xs" data-icon="true" />}>
            <ChevronLeft size={14} aria-hidden />
          </CarouselPrevious>
          <CarouselNext aria-label="Next image" render={<Button data-size="xs" data-icon="true" />}>
            <ChevronRight size={14} aria-hidden />
          </CarouselNext>
        </div>
        <span className="pstdio-image-viewer-position" aria-live="polite">
          {page} / {images.length}
        </span>
      </>
    )}
  </Carousel>
);

/** The viewer's body: one image, or a carousel starting at `initialIndex`. */
export const ImageViewerContent = (props: { images: ImageViewerImage[]; initialIndex?: number }) => {
  const { images, initialIndex = 0 } = props;
  if (images.length === 0) return null;
  if (images.length === 1) return <ImageViewerSlide image={images[0]!} />;
  return <ImageViewerCarousel images={images} initialIndex={Math.max(0, Math.min(initialIndex, images.length - 1))} />;
};

/** Open a larger image or a gallery at the triggering thumbnail. */
export const ImageViewer = (props: ImageViewerProps) => {
  const { images, initialIndex = 0, children, placement = "bottom-start" } = props;
  const { popover, contentRef } = useScopedPopover();
  if (images.length === 0) return <>{children}</>;
  const side = { "bottom-start": "bottom", bottom: "bottom", top: "top", "right-start": "right" } as const;
  return (
    <Popover {...popover}>
      {isValidElement(children) ? <PopoverTrigger render={children} /> : <PopoverTrigger>{children}</PopoverTrigger>}
      <PopoverContent
        ref={contentRef}
        aria-label="Image preview"
        side={side[placement]}
        align={placement.endsWith("-start") ? "start" : "center"}
        sideOffset={6}
        className="pstdio-image-viewer"
        data-testid="image-viewer"
        // Portaled content still bubbles React events to the trigger's ancestors, such as a table row.
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <ImageViewerContent images={images} initialIndex={initialIndex} />
      </PopoverContent>
    </Popover>
  );
};
