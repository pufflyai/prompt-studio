interface RequestTimeoutController {
  timeout: (request: Request, seconds: number) => void;
}

const isWorkspaceCleanup = (method: string, segments: string[]) => {
  const [, resource, , action] = segments;
  if (method === "DELETE") {
    return segments.length === 3 && (resource === "workspaces" || resource === "projects");
  }
  if (method !== "POST") return false;
  if (resource === "workspaces") {
    return segments.length === 4 && (action === "merge" || action === "remove-worktree");
  }
  return (
    resource === "account" && segments.length === 5 && segments[2] === "projects" && segments[4] === "remove-local"
  );
};

const isLongRunningExtensionRequest = (request: Request) => {
  const segments = new URL(request.url).pathname.split("/").filter(Boolean);
  if (segments[0] !== "v1") return false;

  // Workspace cleanup may wait for an extension to release external resources.
  if (isWorkspaceCleanup(request.method, segments)) return true;
  // Agent reads prepare default tools and load their harnesses on first use.
  // Keep that work connected just like an explicit install; ordinary requests keep the server limit.
  if (request.method === "GET" && segments[1] === "agents") return true;

  if (segments[1] !== "projects") return false;
  // Opening a recovered project provisions its folder and extensions before replying.
  if (segments.length === 4 && segments[3] === "open" && request.method === "POST") return true;
  if (segments[3] === "boards" && request.method === "GET") {
    // Listing saved views resolves their fields through the extension's renderer.
    return segments.length === 6 && segments[5] === "views";
  }
  if (segments[3] !== "extensions") return false;
  if (request.method === "GET") {
    // Inventory and workbench metadata can both wait for cold extension preparation.
    return segments.length === 4 || (segments.length === 5 && ["ui", "appearance"].includes(segments[4]!));
  }
  if (request.method !== "POST") return false;

  const preparesSource = segments.length === 6 && (segments[5] === "upgrade" || segments[5] === "reload");
  const isInstall = segments.length === 5 && segments[4] === "install";
  const runsCommand = segments.length === 7 && segments[4] === "commands" && segments[6] === "execute";
  return preparesSource || isInstall || runsCommand;
};

export const disableExtensionPreparationTimeout = (request: Request, server: object) => {
  if (isLongRunningExtensionRequest(request)) (server as RequestTimeoutController).timeout(request, 0);
};
