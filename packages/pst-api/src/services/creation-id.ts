import { z } from "zod";

export class CreationIdConflict extends Error {
  readonly code = "id_already_exists";

  constructor() {
    super("The chosen ID already exists.");
    this.name = "CreationIdConflict";
  }
}

/** Backend admission protects durable creation effects; expose duplicate identities as API conflicts. */
export const createWithChosenId = async <T>(
  id: string | undefined,
  read: (id: string) => unknown | Promise<unknown>,
  create: () => T | Promise<T>,
) => {
  if (id !== undefined) z.uuid().parse(id);
  if (id && (await read(id))) throw new CreationIdConflict();
  try {
    return await create();
  } catch (error) {
    // Preserve the original storage error when the identity was not committed.
    if (
      id &&
      (await Promise.resolve()
        .then(() => read(id))
        .catch(() => undefined))
    )
      throw new CreationIdConflict();
    throw error;
  }
};
