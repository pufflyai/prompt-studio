import { type HomeIdea, homeIdeaScreenshotUrl } from "../home-ideas";
import { HomeIcon } from "./home-icon";

export const HomeIdeaPreview = ({ idea }: { idea: HomeIdea }) => (
  <div className="home-idea-preview">
    {idea.kind === "explore" ? (
      <span role="img" aria-label="Question mark">
        <HomeIcon name="circle-question-mark" size={80} />
      </span>
    ) : (
      (["light", "dark"] as const).map((mode) => (
        <img
          key={mode}
          data-mode={mode}
          src={homeIdeaScreenshotUrl(idea.id, mode)}
          alt={`${idea.title} example interface`}
          draggable={false}
          loading="lazy"
        />
      ))
    )}
  </div>
);
