import { Button } from "@ui-sdk/react/button";
import type { RecentProjectResource } from "../recent-resources";
import { resolveRecentSessionIcon } from "../recent-session-status";
import { HomeIcon as WorkbenchIcon } from "./home-icon";

interface StartRecentListProps {
  resources: RecentProjectResource[];
  onOpen: (resource: RecentProjectResource) => void;
}

export const StartRecentList = (props: StartRecentListProps) => {
  const { resources, onOpen } = props;
  if (resources.length === 0) return null;

  return (
    <section className="home-section">
      <h2>Recently Used</h2>
      <ul className="home-recent">
        {resources.map((resource) => {
          const Status = resolveRecentSessionIcon(resource.status);
          return (
            <li key={resource.id}>
              <Button aria-label={resource.title} title={resource.title} onClick={() => onOpen(resource)}>
                {resource.resource.type === "session" ? (
                  <Status
                    width={16}
                    height={16}
                    aria-label={resource.status ? `Session status: ${resource.status}` : "Session status"}
                  />
                ) : (
                  <WorkbenchIcon name={resource.icon} size={16} />
                )}
                <span>{resource.title}</span>
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
