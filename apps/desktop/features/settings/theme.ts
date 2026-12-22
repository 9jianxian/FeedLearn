import { colorScheme } from "nsh";

const light = {
  surface: "#ffffff", side: "#f0f4f6", raised: "#f8fafb", control: "#eef2f4", hover: "#e4eceb",
  ink: "#171d20", body: "#303b40", muted: "#58656c", faint: "#869398",
  line: "#dfe6e9", border: "#ced8dd", strongBorder: "#83bda4",
  accent: "#006944", tint: "#cdeede", fill: "#006d48", fillHover: "#00583a", progress: "#78bda1",
  danger: "#a83228", dangerBg: "#feeae8", warning: "#994621", warningBg: "#fff1e3",
  archive: "#8a3f58", archiveBg: "#fdecf1", success: "#186755", successBg: "#e6f1eb",
  dim: "#14241e59", paper: ["#ffffff", "#fbf4e4", "#eaf4eb"],
};

const dark: typeof light = {
  surface: "#1b1f25", side: "#22272d", raised: "#232930", control: "#2e353c", hover: "#363f46",
  ink: "#f3f6f7", body: "#e0e6e9", muted: "#aebbc4", faint: "#859490",
  line: "#353d45", border: "#4e5963", strongBorder: "#629780",
  accent: "#8ee6bd", tint: "#124c3c", fill: "#08734e", fillHover: "#11825b", progress: "#64b999",
  danger: "#ffaba4", dangerBg: "#482b2b", warning: "#f4bb86", warningBg: "#433325",
  archive: "#f5afc7", archiveBg: "#442a36", success: "#93dac1", successBg: "#213e35",
  dim: "#04090dac", paper: ["#1b1f25", "#302b24", "#1d302b"],
};

// Read at the binding site so open dialogs and the current card follow a scheme change.
export function palette() {
  return colorScheme() === "dark" ? dark : light;
}
