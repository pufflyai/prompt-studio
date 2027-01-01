// Profile text is part of the user's message, with no change to the system or workspace instructions.
export const profilePrompt = (prompt: string, instructions?: string) => {
  const prefix = instructions?.trim();
  return prefix ? `${prefix}\n\n${prompt}` : prompt;
};
