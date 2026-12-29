import type { CommandModule } from "yargs";
import { apiClient } from "@/features/api-client";

const actions = ["show", "subscribe", "manage", "cancel", "keep"] as const;

const run = (action: (typeof actions)[number]) => {
  const { billing } = apiClient().account;
  const requests = {
    show: () => billing.status(),
    subscribe: () => billing.checkout(),
    manage: () => billing.portal(),
    cancel: () => billing.setCancellation(true),
    keep: () => billing.setCancellation(false),
  };
  return requests[action]();
};

export const accountCommand = {
  command: "account",
  describe: "Manage your Cloud account",
  builder: (yargs) =>
    yargs
      .command(
        "billing [action]",
        "Show, start, pay for or cancel your Cloud subscription",
        (command) =>
          command.positional("action", {
            choices: actions,
            default: "show" as const,
            describe: "subscribe and manage print the address of a payment page",
          }),
        async ({ action }) => {
          console.log(JSON.stringify(await run(action)));
        },
      )
      .demandCommand(1),
  handler: () => {},
} satisfies CommandModule;
