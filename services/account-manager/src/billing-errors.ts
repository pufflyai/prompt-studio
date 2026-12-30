/** The request makes no sense for the subscription as it is now. */
export class BillingRefused extends Error {
  readonly status: number = 409;
}

/** More people use a seat than the number that was asked for. */
export class TooFewSeats extends BillingRefused {
  override readonly status = 422;
  constructor() {
    super("Everyone in your teams needs a seat");
  }
}

/** The provider did not answer, or answered with an error that the person cannot fix. */
export class BillingUnavailable extends Error {}
export class InvalidBillingEvent extends Error {}
