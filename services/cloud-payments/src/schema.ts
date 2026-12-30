import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { accounts } from "pst-account-manager/extension";

// What the payment provider last said about the person who pays. The provider stays the source of truth.
export const subscriptions = pgTable("cloud_subscriptions", {
  accountId: text()
    .primaryKey()
    .references(() => accounts.id),
  customerId: text().notNull().unique(),
  subscriptionId: text(),
  state: text({ enum: ["none", "active", "late", "ended"] })
    .notNull()
    .default("none"),
  // The seats that the payer bought, or chose on the payment page. They limit the payer's teams while the subscription
  // runs, or until that page closes.
  seats: integer().notNull().default(0),
  pageEndsAt: timestamp({ withTimezone: true }),
  // One device changes the seats at a time. If the manager stops during a change, others can start after this.
  changingUntil: timestamp({ withTimezone: true }),
  // Cloud stays on until then after a failed payment.
  pausesOn: timestamp({ withTimezone: true }),
  // When the read of the provider started. An older read never replaces a newer one.
  readAt: timestamp({ withTimezone: true }),
});
