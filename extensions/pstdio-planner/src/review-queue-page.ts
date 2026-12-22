import { l10n, packageAsset } from "@pstdio/sdk/extensions";
import { plannerPage } from "./planner-page";

export const createReviewQueuePage = (baseUrl: string) =>
  plannerPage("review-queue", l10n("reviewQueue.title", "Review Queue"), "list-checks", {
    kind: "webview",
    entry: packageAsset("./src/views/review-queue.tsx", baseUrl),
    capabilities: ["commands.query", "commands.execute"],
  });

export const createReactTickets = (baseUrl: string) =>
  plannerPage(
    "react-tickets",
    l10n("reactTickets.title", "Tickets (React)"),
    "square-kanban",
    {
      kind: "webview",
      entry: packageAsset("./src/views/react-tickets.tsx", baseUrl),
      capabilities: ["commands.query", "commands.execute", "navigation.open", "files.upload"],
    },
    true,
  );
