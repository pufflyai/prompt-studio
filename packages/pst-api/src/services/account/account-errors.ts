export class AccountRequestError extends Error {
  /** 402: this needs another seat. */
  constructor(
    message: string,
    readonly status: 400 | 402 = 400,
  ) {
    super(message);
  }
}
export const accountUnavailableMessage = "Account request unavailable. Check the login and the account service.";
