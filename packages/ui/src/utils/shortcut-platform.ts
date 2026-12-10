export const getShortcutPlatform = () => {
  if (typeof navigator === "undefined") return "linux";

  const platform = navigator.platform?.toLowerCase() ?? "";
  if (platform.includes("mac")) return "mac";
  if (platform.includes("win")) return "win";
  return "linux";
};
