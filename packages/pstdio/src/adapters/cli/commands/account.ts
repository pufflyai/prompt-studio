import type { CommandModule } from "yargs";
import { apiClient } from "@/features/api-client";

const actions = ["show", "subscribe", "seats", "manage", "cancel", "keep"] as const;

interface BillingInput {
  action: (typeof actions)[number];
  seats?: number;
  confirm: boolean;
}

const run = ({ action, seats, confirm }: BillingInput) => {
  const { billing } = apiClient().account;
  const requests = {
    show: () => billing.status(),
    async subscribe() {
      const plan = await billing.status();
      return billing.checkout(seats ?? plan?.usedSeats ?? 1);
    },
    async seats() {
      if (seats === undefined) throw new Error("Say how many seats you want with --seats");
      // More seats are charged at once, so the costs come first.
      return confirm ? billing.setSeats(seats) : billing.quoteSeats(seats);
    },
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
          command
            .positional("action", {
              choices: actions,
              default: "show" as const,
              describe: "subscribe and manage print the address of a payment page",
            })
            .option("seats", { type: "number", describe: "How many seats you want in total" })
            .option("confirm", {
              type: "boolean",
              default: false,
              describe: "Change the number of seats and pay. Without it, seats prints the costs",
            }),
        async (input) => {
          console.log(JSON.stringify(await run(input)));
        },
      )
      .demandCommand(1),
  handler: () => {},
} satisfies CommandModule;
