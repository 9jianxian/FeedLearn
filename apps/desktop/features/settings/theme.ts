import { signal,colorScheme,platform } from "nsh";

const light = {
  surface: "#ffffff", side: "#f2f5f3", raised: "#f6f8f7", control: "#edf1ef", hover: "#e6ebe8",
  match:"#f5cf5570", activeMatch:"#eb9425bc",
  ink: "#192723", body: "#303b40", muted: "#52605c", faint: "#586966",
  line: "#e1e6e3", border: "#ced6d1", strongBorder: "#83bda4",
  accent: "#09634f", tint: "#deeee7", fill: "#10644f", fillHover: "#00583a", progress: "#85ac9c",
  danger: "#a83228", dangerBg: "#feeae8", warning: "#994621", warningBg: "#fff1e3",
  archive: "#8a3f58", archiveBg: "#fdecf1", success: "#186755", successBg: "#e6f1eb",
  blue: "#315c85", blueBg:"#e8eff8", highlight:"#feefbf", highlightInk:"#583804",
  dim: "#11292170", paper: ["#ffffff", "#fbf4e4", "#eaf4eb"],
};

const dark: typeof light = {
  surface: "#1b1f25", side: "#22272d", raised: "#232930", control: "#2e353c", hover: "#363f46",
  match:"#98712f78", activeMatch:"#875416",
  ink: "#f3f6f7", body: "#e0e6e9", muted: "#c3cdd1", faint: "#abb9bd",
  line: "#3d4650", border: "#586572", strongBorder: "#629780",
  accent: "#8ee6bd", tint: "#263f38", fill: "#08734e", fillHover: "#096643", progress: "#64b999",
  danger: "#ffaba4", dangerBg: "#482b2b", warning: "#f4bb86", warningBg: "#433325",
  archive: "#f5afc7", archiveBg: "#442a36", success: "#93dac1", successBg: "#213e35",
  blue:"#a7cdfd", blueBg:"#26394e", highlight:"#62491f", highlightInk:"#ffe4a0",
  dim: "#04090dac", paper: ["#1b1f25", "#302b24", "#1d302b"],
};

const phoneDark:typeof dark={
  ...dark,
  surface:"#14191d", side:"#1c2227", raised:"#232b30", control:"#2a3339", hover:"#344049",
  ink:"#f6f8fa", body:"#e3e9ec", muted:"#bdcbd1", faint:"#a9b9c1",
  line:"#39444b", border:"#54616b", strongBorder:"#73b7a3",
  accent:"#88e8c2", tint:"#1d4339", fill:"#076b4a", fillHover:"#065a3f",
  paper:["#14191d","#29241f","#152a24"],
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
