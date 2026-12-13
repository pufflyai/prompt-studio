export const memoryCategories = ["general", "project", "preferences", "workflow", "decisions"] as const;
export type MemoryCategory = (typeof memoryCategories)[number];
