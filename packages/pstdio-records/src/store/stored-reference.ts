import { Database } from "bun:sqlite";
import { hasReference } from "./ref-query";

/** Host maintenance reads only the reference indexes of an unopened space. */
export const storedReferenceExists = (path: string, id: string) => {
  const db = new Database(path, { readonly: true });
  try {
    return hasReference(db, id, "in") || hasReference(db, id, "out");
  } finally {
    db.close();
  }
};
