import { Image } from "nsh";

const shapes = {
  plus:"M12 5v14M5 12h14",
  sort:"M5 5h14M5 12h10M5 19h6",
  filter:"M3 5h18l-7 8v6l-4 2v-8z",
  clipboard:"M9 5H6a2 2 0 0 0-2 2v13a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7a2 2 0 0 0-2-2h-3M9 3h6v4H9z",
  code:"M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
  unwrap:"M3 6h18M3 18h9M3 12h18m-3-3 3 3-3 3",
  wrap:"M3 6h18M3 11h14a4 4 0 0 1 0 8h-5M15 16l-3 3 3 3M3 16h4",
  tasks:"M4 5h16v4H4zM4 13h16M4 17h9M17 18l2 2 3-4",
  tag:"M3 3h9l9 9-9 9-9-9zM7 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  memo:"M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H10l-5 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z",
  edit:"M4 16 16 4l4 4L8 20l-5 1zM14 6l4 4",
  marker:"m9 13 8-10 5 5-10 8-3-3Zm0 0-3 1-3 5h6l3-3M3 22h15",
  eraser:"m3 13 10-10 8 8-9 9H9zM8 8l8 8M11 20h10",
  chart:"M3 3v18h18M8 17v-5M13 17V5M18 17V9",
  keys:"M2 5h20v14H2zM6 9h1M10 9h1M14 9h1M18 9h.2M6 12h1M10 12h1M14 12h1M18 12h.2M8 15h8",
  fullScreen: "M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6",
  focus: "M4 4h16v16H4zM8 8h8M8 12h8M8 16h5",
  Note: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M11 11h1v6m-1 0h2M12 7v.4",
  Tip: "M9 16c0-3-4-3-4-8a7 7 0 0 1 14 0c0 5-4 5-4 8M9 19h6M11 22h2",
  Important: "M4 3h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-8l-5 5v-5H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M12 7v3m0 3v.25",
  Warning: "M11 3a1.2 1.2 0 0 1 2 0l9 16a1.2 1.2 0 0 1-1 2H3a1.2 1.2 0 0 1-1-2ZM12 9v4m0 4v.2",
  Caution: "M8 2h8l6 6v8l-6 6H8l-6-6V8ZM12 7v6m0 4v.25",
  locate: "M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  measure:"M3 4v16M21 4v16M7 7h10M7 12h10M7 17h7",
  sidebar: "M3 4h18v16H3zM9 4v16M5 8h2M5 12h2",
  back: "M20 12H4M11 5l-7 7 7 7",
  settings: "M3 7h4M11 7h10M3 17h10M17 17h4M11 7a2 2 0 1 1-4 0a2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0a2 2 0 1 1 4 0",
  rss: "M4 5a15 15 0 0 1 15 15M4 11a9 9 0 0 1 9 9M7 19a1.5 1.5 0 1 1-3 0a1.5 1.5 0 1 1 3 0",
  clock: "M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0 M12 7v5l3 2",
  review: "M4 11a8 8 0 1 1 2 6M4 5v6h6M9 13l2 2 5-6",
  library: "M4 4h4v16H4zM11 4v16M14 5l4-1 3 15-4 1z",
  folder: "M3 6a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 10h18",
  tick: "M5 12l5 5 9-10",
  trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7",
  stream: "M4 6h16v12H4z M7 3h10 M7 21h10 M9 10h6 M9 14h3",
  contents: "M4 6H5M9 6H20M4 12H5M9 12H20M4 18H5M9 18H20",
  bookmark: "M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17L6 21Z",
  external: "M14 4h6v6M20 4L10 14M10 5H5v14h14v-5",
  photos: "M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M17 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  check: "M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0 M8 12l3 3 5-6",
  hide: "M3 3l18 18M10 5Q17 4 22 12L19 16M5 8L2 12Q8 22 16 18 M10 10a3 3 0 0 0 4 4",
  history: "M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2",
  file: "M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4",
  import: "M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3zM7.5 12h9M12 7.5v9",
  up: "M5 15l7-7 7 7",
  left: "M15 5l-7 7 7 7",
  more: "M4 12h.8M11.6 12h.8M19.2 12h.8",
  right: "M9 5l7 7-7 7",
  down: "M5 9l7 7 7-7",
  arrow: "M4 12H20M14 6l6 6-6 6",
  close: "M6 6l12 12M6 18L18 6",
  zoomIn: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M6 10h8m-4-4v8",
  zoomOut: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M6 10h8",
  fit: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 9h10v6H7z",
  actual: "M3 9l3-2v10M16 9l3-2v10M12 9v.5m0 5v.5",
  search: "M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15l6 6",
  shuffle: "M3 6h3c5 0 7 12 12 12h3M18 15l3 3-3 3M3 18h3c2 0 3-2 4-3M14 9q2-3 4-3h3M18 3l3 3-3 3",
  backup: "M3 7h17l-4-4M21 17H4l4 4M20 7l-4 4M4 17l4-4",
  archive: "M3 4h18v4H3zM5 8v12h14V8M9 12h6",
  restore: "M9 6L4 11l5 5M4 11h11q6 0 6 7",
  book: "M12 6Q8 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q16 3 12 6V20",
};
export type Glyph = keyof typeof shapes;

export function iconSource(name:Glyph,color:string){
  return "data:image/svg+xml,"+encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="' +
    shapes[name] + '" fill="none" stroke="' + color +
    '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  );
}
export function Icon(props: { name: Glyph; color: string; size?: number }) {
  return (
    <Image
      style={{ width: props.size ?? 19, height: props.size ?? 19 }}
      src={iconSource(props.name,props.color)}
    />
  );
}
