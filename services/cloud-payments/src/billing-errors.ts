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

/** Paying for more seats failed, and the number of seats is what it was before. */
export class PaymentNotCompleted extends BillingRefused {
  override readonly status = 402;
  constructor() {
    super("The payment was not completed. Go back to the seats you already paid for first, then add more.");
  }
}

export class SeatChangeRunning extends BillingRefused {
  override readonly status = 423;
  constructor() {
    super("Another change to your seats is not finished yet. Try again in a moment.");
  }
}

/** The provider did not answer, or answered with an error that the person cannot fix. */
export class BillingUnavailable extends Error {}
export class InvalidBillingEvent extends Error {}
