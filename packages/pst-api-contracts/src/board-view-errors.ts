export class LastBoardViewError extends Error {
  constructor() {
    super("A board must keep at least one view");
  }
}
