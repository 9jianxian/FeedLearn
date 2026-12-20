import { Image } from "nsh";

const shapes = {
  rss: "M4 5a15 15 0 0 1 15 15M4 11a9 9 0 0 1 9 9M7 19a1.5 1.5 0 1 1-3 0a1.5 1.5 0 1 1 3 0",
  clock: "M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0 M12 7v5l3 2",
  spark: "M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3Z M19 2v6M16 5h6",
  stream: "M4 6h16v12H4z M7 3h10 M7 21h10 M9 10h6 M9 14h3",
  bookmark: "M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17L6 21Z",
  check: "M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0 M8 12l3 3 5-6",
  hide: "M3 3l18 18M10 5Q17 4 22 12L19 16M5 8L2 12Q8 22 16 18 M10 10a3 3 0 0 0 4 4",
  history: "M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2",
  file: "M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4",
  import: "M12 15V3M7 8l5-5 5 5M4 14v5q0 1 1 1h14q1 0 1-1v-5",
  up: "M5 15l7-7 7 7",
  down: "M5 9l7 7 7-7",
  arrow: "M4 12H20M14 6l6 6-6 6",
  close: "M6 6l12 12M6 18L18 6",
  search: "M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15l6 6",
  shuffle: "M3 6h3c5 0 7 12 12 12h3M18 15l3 3-3 3M3 18h3c2 0 3-2 4-3M14 9q2-3 4-3h3M18 3l3 3-3 3",
  backup: "M3 4h18v5H3zM5 9v11h14V9M10 13h4",
  archive: "M3 4h18v4H3zM5 8v12h14V8M9 12h6",
  restore: "M9 6L4 11l5 5M4 11h11q6 0 6 7",
  book: "M12 6Q8 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q16 3 12 6V20",
};
export type Glyph = keyof typeof shapes;

function uri(svg: string) {
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
export function Icon(props: { name: Glyph; color: string; size?: number }) {
  return (
    <Image
      style={{ width: props.size ?? 19, height: props.size ?? 19 }}
      src={uri(
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="' +
          shapes[props.name] +
          '" fill="none" stroke="' +
          props.color +
          '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      )}
    />
  );
}
export const logo = uri(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">
<rect width="40" height="40" rx="12" fill="#6154df"/>
<path d="M10 14L25 8l6 3-15 6z" fill="#fff"/>
<path d="M10 15l6 3v14l-6-3z" fill="#bcb3ff"/>
<path d="M17 18l14-6v6l-14 6zM17 26l9-4v6l-9 4z" fill="white"/>
</svg>`);

export const books =
  uri(`<svg xmlns="http://www.w3.org/2000/svg" width="244" height="142" viewBox="0 0 244 142">
<ellipse cx="126" cy="119" rx="78" ry="11" fill="#e0dffc"/>
<g stroke="#aea7ff" stroke-linejoin="round" stroke-width="1.5">
<path fill="#bcb9fa" d="M51 90l82-28 65 24-83 35-64-21z"/>
<path fill="#fff" d="M53 86l65 18 76-25v10l-78 30-63-21z"/>
<path fill="#8781ee" stroke="#6860da" d="M50 87l78-30 70 21-83 32-65-19z"/>
<path fill="#7770d9" stroke="#6860da" d="M50 87l65 21v13l-65-21z"/>
<path fill="#fefeff" d="M62 68l60 24 66-24v11l-67 24-59-22z"/>
<path fill="#c9c6ff" d="M61 66l69-22 59 23-67 27z"/>
<path fill="#fff" stroke="#7971d9" d="M66 34q40 3 58 37 23-28 60-33l-9 37q-27 0-54 17-28-19-56-21z"/>
<path fill="#dedbff" stroke="#7971d9" d="M77 24q34 6 47 47l-3 20q-17-27-47-33z"/>
<path fill="#fff" stroke="#7971d9" d="M124 71q11-32 47-46l-4 34q-30 7-46 32z"/>
<path d="M135 66l23-18M136 58l19-15M86 37l19 15M86 46l17 13" fill="none" stroke-linecap="round"/>
</g>
<path fill="#ef9a5c" d="M86 99l11 4v20l-6-7-5 3z"/>
<path fill="#8071ed" d="M44 32q1 10 11 11-10 1-11 11-1-10-11-11 10-1 11-11m149 16q1 6 7 7-6 1-7 7-1-6-7-7 6-1 7-7"/>
<path fill="#f2aa5c" d="M132 10q1 11 11 12-10 1-11 11-1-10-11-11 10-1 11-12"/>
<circle cx="198" cy="102" r="3" fill="#f6b86f"/><circle cx="40" cy="77" r="3" fill="#afa4ff"/>
</svg>`);
