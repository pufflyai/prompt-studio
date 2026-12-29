import { eq } from "drizzle-orm";
import { rejection } from "./accounts";
import type { RelayTransaction } from "./database";
import { projectHomes } from "./document-schema";

type Reader = Pick<RelayTransaction, "select">;

/** The project key that holds a place's data, or null when the project moved away from there. */
export const findProjectHome = async (db: Reader, placeKey: string) => {
  const [home] = await db.select().from(projectHomes).where(eq(projectHomes.placeKey, placeKey));
  return home ? home.projectKey : placeKey;
};

export const requireProjectHome = async (db: Reader, placeKey: string) => {
  const key = await findProjectHome(db, placeKey);
  if (!key) throw rejection(410, "project-retired");
  return key;
};
