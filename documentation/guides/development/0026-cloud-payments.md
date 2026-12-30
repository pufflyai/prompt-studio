# Payments for Cloud

The hosted service sells Cloud per person. All of it lives in the private `pst-cloud-payments` workspace under `services/cloud-payments/`. If you [host Cloud yourself](0012-portable-cloud-deployment.md), you do not need this guide: the `account-manager` image has no payment code, table, setting or provider library, and [you decide who gets Cloud](0012-portable-cloud-deployment.md#who-gets-cloud).

## How it fits to the account manager

- `services/cloud-payments/src/server.ts` starts the account manager and passes it a `ManagerExtension`: rules for who has Cloud and who can join a team, the `/v1/billing` requests, and the background sync.
- The manager calls these rules inside its own transactions. Without them, it uses grants and `CLOUD_ACCESS`, and a team has no limit. The rules are in `services/account-manager/src/cloud-rules.ts` and do not mention payments.
- Payments have one table, `cloud_subscriptions`, in the manager's database, with their own migrations in `services/cloud-payments/drizzle/`. They use up to two connections of their own, next to `DATABASE_POOL_MAX`.
- `infra/cloud-payments/Dockerfile` builds an image that replaces the `account-manager` image of a deployment. It accepts the same settings and commands. Its `migrateAccountManager` also creates the table. Releases do not publish this image yet.

Run the tests with `bun run --cwd services/cloud-payments test:integration`. After changing `src/schema.ts`, run `db:generate` there.

## What a subscription covers

One subscription belongs to the personal account of the person who pays. It covers that person, every team they own and everyone in those teams. The payer buys a number of seats. Each different person in those teams uses one, and so does the payer. While a subscription is paid, `relay` is on for all these accounts. Operator grants keep working next to it, and the people in a team with a grant need no seat.

## Turn payments on

Payments work only in Stripe's test mode until Teams launches. The service refuses to start with a live key.

1. In Stripe's test mode, create a product with a monthly price for one seat. Set the tax behavior of the price to inclusive or exclusive. Without it, payments are not available. Turn on Stripe Tax, because the payment page calculates it. Turn on only payment methods that support [pending updates](https://docs.stripe.com/billing/subscriptions/pending-updates), such as cards, Link and PayPal. With others, such as SEPA debit, nobody can add seats.
2. In the customer portal settings, allow changing the payment method and reading invoices. Turn off changing quantities and plans, because the manager checks that everyone keeps a seat.
3. Add a webhook for `https://<manager address>/v1/billing/events` with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`.
4. In the settings for failed payments, let Stripe retry for longer than 14 days before it cancels a subscription. Cancelling ends Cloud at once, also when some of the 14 days are left.
5. Use the payments image for the manager, and add these values to its secrets. Helm reads them from `manager.runtimeSecret`. The Terraform app module does not have them yet.

| Setting | Value |
| --- | --- |
| `BILLING_SECRET` | The secret or restricted test key of Stripe |
| `BILLING_EVENT_SECRET` | The signing secret of the webhook |
| `BILLING_SEAT_PRICE_ID` | The ID of the price for one seat |

A missing value, or `CLOUD_ACCESS=everyone`, stops the service from starting.

To turn payments off, first cancel the subscriptions in Stripe, and give Cloud to the people who should keep it with a [grant](0007-account-manager.md#cloud-early-access). Then go back to the `account-manager` image. That image does not read subscriptions. Everyone without a grant loses Cloud at once, and Stripe keeps charging the subscriptions that you did not cancel.

For the [operator inspection](0012-portable-cloud-deployment.md#operator-inspection) of an account, run `services/cloud-payments/scripts/account-inspection.ts`. The manager's own script does not know about subscriptions and shows no Cloud for people who pay.

To change the price, create a new price on the same product and set its ID. People who subscribed before keep paying their old price. The payment page always uses the currency of the price, so it asks for the same amount as the app. Amounts exist only at the provider. Do not write them in code, documentation or tests.

If a request answers 503, the log entry `billing.unavailable` names the reason.

## Requests

All requests except the last two carry a device credential and act for its personal account.

| Request | Result |
| --- | --- |
| `GET /v1/billing` | State, currency, interval, whether tax is included, lines, total, used seats, and the date of the next payment, the end or the pause. Without a subscription, the lines show what one costs now. |
| `POST /v1/billing/checkout` `{ seats }` | `{ url }` of the payment page. An open page is used again while its number of seats is right. After a failed payment, it is the page that repairs the payment. |
| `GET /v1/billing/seats?seats=<number>` | What this number of seats costs now and with each next payment, and how many seats are paid already |
| `POST /v1/billing/seats` `{ seats }` | Changes the number of seats. `url` in the answer is a payment page. The new seats start after the person paid there. |
| `POST /v1/billing/portal` | `{ url }` of the page for the payment method and invoices |
| `POST /v1/billing/cancellation` `{ cancel }` | Ends the subscription after the paid month, or keeps it |
| `POST /v1/billing/events` | Receives signed events from the provider |
| `GET /v1/billing/return` | The page that the browser shows after paying |

## Seats

- Inviting and joining need a free seat. Someone who has a seat through another team of the same owner can always join. Without a free seat, these requests return 402, and the join page says to ask the owner. The link works again after the owner adds a seat.
- A new link has a place for each person who can still join, up to ten.
- A new team owner needs a seat for everyone in the team if they have a subscription.
- More seats are paid at once, for the rest of the month. Fewer seats are not refunded and lower the next payment. They can come back in the same month without another charge. The provider keeps the number of paid seats, so a restore does not charge for them again.
- If the bank wants the person to confirm a payment for more seats, the old number stays until they do. One case has no page to confirm on: the person has fewer seats than they paid for this month, and asks for more than that. If that payment does not go through at once, nothing changes, and the manager answers 402 and asks them to go back to the paid number first. If the provider gives no clear answer, the manager answers 503 and takes nothing back, because the payment can still go through. The number can then stay at the seats that are already paid, and the next payment is for that number until the person lowers it.
- Someone who leaves frees their seat. The bill changes only when the payer changes the number of seats, which cannot be lower than the people who use one.
- The manager checks the stored number of seats and never waits for the provider when someone joins. While a payment page is open, the number on that page is the limit. After the subscription ended, or the page closed without a payment, nothing limits the teams, but Cloud is off for them.
- One device changes the seats at a time, and another one gets 423. During a change, the lower one of the old and the new number is the limit.
- If you remove the operator grant of a team, its people stay. They need seats from then on, so nobody new can join until the owner has bought enough.

## How the state stays correct

`cloud_subscriptions` stores what the provider said last. An event only names the customer to read again, so events may arrive late, twice or in another order.

- After a failed payment, the state is `late` and Cloud stays on until 14 days after the start of the period that was not paid. Later failures and a restored database do not extend this. When the 14 days are over or the subscription has ended, new Cloud access is refused. Projects, memberships and keys stay, and paying resumes sync.
- Every hour and at each start, the manager reads all subscriptions. If the provider cannot list them, it tries again every minute. One customer that cannot be read is reported as `billing_sync_failed` and does not hold up the others. This repairs missed events, and finds subscriptions again after a [restore](0007-account-manager.md#recovery), because snapshots do not include them.

Several services can share one Stripe account. Each customer stores the address of its service, and other services ignore it. To end a subscription by hand, cancel it in Stripe. Do not delete the customer. The log entry `billing.subscription.duplicate` names an account with more than one subscription. Cancel and refund the extra one in Stripe.
