import { signal,colorScheme,platform } from "nsh";

const light = {
  darkMode:false,
  codePaper:"#f8f9fa", codeEdge:"#e3e6e9", codeDot:"#d0d5d9", codeHint:"#63707b",
  surface: "#ffffff", side: "#f5f6f5", raised: "#f7f8f7", control: "#edf0ef", hover: "#e6ebe8",
  match:"#5accc85c", activeMatch:"#61d4cb",
  marker:"#926300", markerBg:"#fff0b8", note:"#286bad", noteBg:"#eaf3fd",
  cover:"#7945ad", coverBg:"#f0e9fb", blank:"#ded3f1",
  ink: "#1c2522", body: "#303936", muted: "#58635f", faint: "#64706c",
  line: "#e5e8e6", border: "#ced6d1", strongBorder: "#83bda4",
  accent: "#09634f", tint: "#e1f0ea", fill: "#10644f", fillHover: "#00583a", progress: "#40866f",
  danger: "#a83228", dangerBg: "#feeae8", warning: "#994621", warningBg: "#fff1e3",
  archive: "#8a3f58", archiveBg: "#fdecf1", success: "#186755", successBg: "#e6f1eb",
  blue: "#315c85", blueBg:"#e8eff8", highlight:"#feefbf", highlightInk:"#583804",
  dim: "#11292170", paper: ["#ffffff", "#fbf4e4", "#eaf4eb"],
};

const dark: typeof light = {
  darkMode:true,
  codePaper:"#151517", codeEdge:"#2d2e32", codeDot:"#393a3e", codeHint:"#989fa9",
  surface: "#191a1c", side: "#1f2023", raised: "#222428", control: "#2b2d32", hover: "#33363b",
  match:"#3daaa758", activeMatch:"#116662",
  marker:"#f3ca61", markerBg:"#51401f", note:"#85baff", noteBg:"#20354a",
  cover:"#c6a7ff", coverBg:"#382d4a", blank:"#51416a",
  ink: "#f2f3f4", body: "#e6e7e9", muted: "#bec3ca", faint: "#aeb4bc",
  line: "#35383d", border: "#51555d", strongBorder: "#70a58c",
  accent: "#62c9a8", tint: "#213b34", fill: "#08734e", fillHover: "#096643", progress: "#64b999",
  danger: "#ffaba4", dangerBg: "#482b2b", warning: "#f4bb86", warningBg: "#433325",
  archive: "#f5afc7", archiveBg: "#442a36", success: "#93dac1", successBg: "#213e35",
  blue:"#a7cdfd", blueBg:"#26394e", highlight:"#62491f", highlightInk:"#ffe4a0",
  dim: "#04090dac", paper: ["#191a1c", "#302b24", "#1d302b"],
};

const phoneDark:typeof dark={
  ...dark,
  surface:"#17181a", side:"#1e2022", raised:"#232528",
  muted:"#bec3c8", faint:"#b3bac2", accent:"#76d5b4",
  paper:["#17181a","#29241f","#152a24"],
};

export const paperScheme=signal(0);
const charcoal={...dark,surface:"#242629",side:"#202225",paper:[...dark.paper,"#242629","#000000"]};
const oled={...phoneDark,surface:"#000000",side:"#090b0b",raised:"#111414",paper:[...phoneDark.paper,"#242629","#000000"]};
// Read at the binding site so open dialogs and the current card follow a scheme change.
export function palette() {
  if(paperScheme()===4)return oled;
  if(paperScheme()===3)return charcoal;
  if(colorScheme()!=="dark")return light;
  return platform.os==="android"?phoneDark:dark;
}
