import { colorScheme } from "nsh";

const light = {
  surface: "#ffffff", side: "#f5f7f5", raised: "#f6f8f7", control: "#eef3f0", hover: "#e6eeea",
  ink: "#232c2b", body: "#36433f", muted: "#65716e", faint: "#909a97",
  line: "#e2e7e4", border: "#dbe2de", strongBorder: "#a1c8b8",
  accent: "#166457", tint: "#e2ede7", fill: "#166457", fillHover: "#104f45", progress: "#448c76",
  danger: "#a83228", dangerBg: "#feeae8", warning: "#994621", warningBg: "#fff1e3",
  archive: "#8a3f58", archiveBg: "#fdecf1", success: "#186755", successBg: "#e6f1eb",
  dim: "#14241e59", paper: ["#ffffff", "#fbf4e4", "#eaf4eb"],
};

const dark: typeof light = {
  surface: "#1b2124", side: "#14191c", raised: "#21292d", control: "#293338", hover: "#303d42",
  ink: "#edf2ef", body: "#d5dfdb", muted: "#acbab7", faint: "#859490",
  line: "#303b3f", border: "#405054", strongBorder: "#54897a",
  accent: "#81d9be", tint: "#213f39", fill: "#247360", fillHover: "#2b806b", progress: "#65baa3",
  danger: "#ffaba4", dangerBg: "#482b2b", warning: "#f4bb86", warningBg: "#433325",
  archive: "#f5afc7", archiveBg: "#442a36", success: "#93dac1", successBg: "#213e35",
  dim: "#04090dac", paper: ["#20272b", "#302b24", "#1d302b"],
};

// Read at the binding site so open dialogs and the current card follow a scheme change.
export function palette() {
  return colorScheme() === "dark" ? dark : light;
}
