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
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { useState } from "react";
import { type HomeIdeaId, homeIdeas } from "../home-ideas";
import { HomeIcon } from "./home-icon";
import { HomeIdeaPreview } from "./home-idea-preview";
import { HomeNotice } from "./home-notice";

export const HomePromptCarousel = ({ onBuild }: { onBuild: (idea: HomeIdeaId) => Promise<void> }) => {
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<HomeIdeaId>();
  const [error, setError] = useState<{ idea: HomeIdeaId; message: string }>();
  const build = async (id: HomeIdeaId) => {
    if (pending) return;
    setPending(id);
    setError(undefined);
    try {
      await onBuild(id);
    } catch (reason) {
      setPage(homeIdeas.findIndex((idea) => idea.id === id) + 1);
      setError({ idea: id, message: reason instanceof Error ? reason.message : String(reason) });
    } finally {
      setPending(undefined);
    }
  };
  return (
    <section className="home-section">
      <h2>Turn this page into the tool you need</h2>
      <Carousel
        aria-label="Home page ideas"
        page={page}
        loop
        onPageChange={(next) => {
          setPage(next);
          if (error && homeIdeas[next - 1]?.id !== error.idea) setError(undefined);
        }}
      >
        <CarouselViewport>
          <CarouselContent>
            {homeIdeas.map((idea) => (
              <CarouselItem key={idea.id}>
                <article aria-label={idea.title} className="home-idea">
                  <HomeIdeaPreview idea={idea} />
                  <div className="home-idea-body">
                    <h3>{idea.title}</h3>
                    <p>{idea.description}</p>
                    <Popover
                      open={error?.idea === idea.id}
                      onOpenChange={(open) => {
                        if (!open && error?.idea === idea.id) setError(undefined);
                      }}
                    >
                      <PopoverTrigger
                        data-variant="solid"
                        disabled={Boolean(pending)}
                        aria-busy={pending === idea.id}
                        onClick={() => void build(idea.id)}
                      >
                        {idea.kind === "explore" ? "Get ideas" : "Build this!"}
                      </PopoverTrigger>
                      <PopoverContent
                        align="start"
                        aria-label={idea.kind === "explore" ? "Could not explore ideas" : "Could not start building"}
                      >
                        {error?.idea === idea.id && (
                          <HomeNotice
                            title={idea.kind === "explore" ? "Could not explore ideas" : "Could not start building"}
                            onClose={() => setError(undefined)}
                          >
                            {error.message}
                          </HomeNotice>
                        )}
                      </PopoverContent>
                    </Popover>
                  </div>
                </article>
              </CarouselItem>
            ))}
          </CarouselContent>
        </CarouselViewport>
        <div className="home-carousel-controls">
          <CarouselIndicatorGroup aria-label="Choose an idea">
            {homeIdeas.map(({ id, title }, index) => (
              <CarouselIndicator key={id} page={index + 1} aria-label={`Show ${title}`} />
            ))}
          </CarouselIndicatorGroup>
          <div>
            <CarouselPrevious aria-label="Previous idea">
              <HomeIcon name="chevron-left" />
            </CarouselPrevious>
            <CarouselNext aria-label="Next idea">
              <HomeIcon name="chevron-right" />
            </CarouselNext>
          </div>
        </div>
      </Carousel>
    </section>
  );
};
