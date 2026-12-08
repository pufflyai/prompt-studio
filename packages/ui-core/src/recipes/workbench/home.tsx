/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import {
  Carousel,
  CarouselContent,
  CarouselIndicator,
  CarouselIndicatorGroup,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  CarouselViewport,
} from "@ui-sdk/react/carousel";
import type { ReactNode } from "react";
import { Card } from "../../components/feedback";
import { muted, stack } from "../../components/layout";
import { WorkbenchScroll } from "./surfaces";

const home = css(stack, {
  boxSizing: "border-box",
  maxInlineSize: "var(--pstdio-content-width)",
  marginInline: "auto",
  padding: "var(--pstdio-space-3xl) var(--pstdio-space-xl)",
  gap: "var(--pstdio-space-2xl)",
  "& h1": { fontSize: "var(--pstdio-font-title)" },
  "& h2": { margin: 0, fontSize: "var(--pstdio-font-subtitle)", fontWeight: "var(--pstdio-font-medium)" },
});

export const WorkbenchHome = ({ label, title, children }: { label: string; title: string; children: ReactNode }) => (
  <WorkbenchScroll label={label}>
    <div css={home}>
      <h1>{title}</h1>
      {children}
    </div>
  </WorkbenchScroll>
);

interface Shortcut {
  id: string;
  label: string;
  icon?: ReactNode;
}

export const WorkbenchShortcuts = ({
  title,
  items,
  onOpen,
}: {
  title: string;
  items: readonly Shortcut[];
  onOpen: (id: string) => void;
}) => (
  <section css={stack}>
    <h2>{title}</h2>
    <div css={[stack, { gap: "var(--pstdio-space-xs)" }]}>
      {items.map(({ id, label, icon }) => (
        <Button
          key={id}
          data-variant="ghost"
          css={{ justifyContent: "start", textAlign: "start" }}
          onClick={() => onOpen(id)}
        >
          {icon}
          {label}
        </Button>
      ))}
    </div>
  </section>
);

interface Idea {
  id: string;
  title: string;
  description: string;
  action: string;
  artwork: ReactNode;
}

const carousel = css({
  gridTemplateColumns: "minmax(0, 1fr) auto auto",
  maxInlineSize: "none",
  '& > [data-slot="carousel-viewport"]': { gridColumn: "1 / -1" },
  '& > [data-slot="carousel-indicator-group"]': { gridRow: 2, gridColumn: 1, justifyContent: "start" },
  '& > [data-slot="carousel-previous"]': { gridRow: 2, gridColumn: 2 },
  '& > [data-slot="carousel-next"]': { gridRow: 2, gridColumn: 3 },
});

const artworkStyle = css({
  display: "grid",
  placeItems: "center",
  aspectRatio: "16 / 10",
  backgroundColor: "var(--pstdio-surface-subtle)",
  borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
  "& > img": { inlineSize: "100%", blockSize: "100%", objectFit: "cover" },
});

export const IdeaCarousel = ({
  title,
  label,
  items,
  onChoose,
}: {
  title: string;
  label: string;
  items: readonly Idea[];
  onChoose: (id: string) => void;
}) => (
  <section css={stack}>
    <h2>{title}</h2>
    <Carousel aria-label={label} css={carousel} loop>
      <CarouselViewport>
        <CarouselContent>
          {items.map(({ id, title, description, action, artwork }) => (
            <CarouselItem key={id} aria-label={title}>
              <Card aria-label={title} css={{ padding: 0, gap: 0, overflow: "hidden" }}>
                <div css={artworkStyle}>{artwork}</div>
                <div css={[stack, { padding: "var(--pstdio-space-lg)" }]}>
                  <h3 css={{ margin: 0 }}>{title}</h3>
                  <p css={muted}>{description}</p>
                  <Button data-variant="solid" css={{ justifySelf: "start" }} onClick={() => onChoose(id)}>
                    {action}
                  </Button>
                </div>
              </Card>
            </CarouselItem>
          ))}
        </CarouselContent>
      </CarouselViewport>
      <CarouselIndicatorGroup aria-label="Select an idea">
        {items.map(({ id, title }, index) => (
          <CarouselIndicator key={id} page={index + 1} aria-label={`Show ${title}`} />
        ))}
      </CarouselIndicatorGroup>
      <CarouselPrevious aria-label="Previous idea" />
      <CarouselNext aria-label="Next idea" />
    </Carousel>
  </section>
);
