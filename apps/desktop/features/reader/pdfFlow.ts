import type { Card } from "../../reader";

type Location = { page: number; part: number; total: number };
type Run = { kind: "title" | "heading" | "code" | "body" | "table" | "item"; text: string; bullet?:string };
const listItem = /^\s*([•●○▪◦‣◆·]|[-*+]\s|\d{1,3}[.)、](?!\d)|[（(]\d{1,3}[)）])\s*(\S.*)$/;
const joinWrap = (a:string,b:string) => /[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(b) ? " " : "";
export function pdfPages(trail:string){
  const hit=/^PDF · 第 (\d+)(?:[–-](\d+))? 页(?: · |$)/.exec(trail);
  if(!hit)return;
  const first=+hit[1],last=+(hit[2]??hit[1]);
  if(first>0&&last>=first)return {first,last};
}

// Keep the selected fragment when many cards share a page. A gap between
// imported ranges has no text target, even if it follows a known chapter.
export function pdfCardAt(cards:readonly Pick<Card,"trail">[],page:number,prefer=-1){
  const contains=(i:number)=>{
    const range=pdfPages(cards[i]?.trail??"");
    return !!range&&page>=range.first&&page<=range.last;
  };
  if(contains(prefer))return prefer;
  return cards.findIndex((_,i)=>contains(i));
}

type PdfCard = Pick<Card, "id" | "name" | "trail" | "dismissed" | "rss">;

function location(trail: string): Location | undefined {
  const parts = /^PDF · 第 (\d+) 页(?: · (\d+)\/(\d+))?$/.exec(trail);
  if (!parts) return;
  const page = Number(parts[1]), part = Number(parts[2] ?? 1), total = Number(parts[3] ?? 1);
  if (page > 0 && part > 0 && part <= total) return { page, part, total };
}

function consecutive(a: Location, b: Location) {
  return a.part < a.total
    ? b.page === a.page && b.part === a.part + 1 && b.total === a.total
    : b.page === a.page + 1 && b.part === 1;
}

// The extractor uses closed ATX markers. Literal "# text" in a PDF stays literal.
const heading = /^(#{1,2}) (.+) \1$/;
const numbered = /^(?:\d+(?:\.\d+)+(?:\s+|[、.]|(?=[一-龥]))|\d+(?:、\s*|\.(?!\d)\s*)|[一二三四五六七八九十]+、|第[一二三四五六七八九十\d]+[章节])\S/;
const fence = (line: string) => /^(`{3,}|~{3,}|'{3}|"{3})(?:[\w.+-]+)?$/.exec(line.trim().replace(/[‘’]/g, "'").replace(/[“”]/g, '"'))?.[1];
const isHeading = (line: string) => heading.test(line) || (!line.startsWith("    ") && numbered.test(line.trim()) && line.length <= 100);

// A card may start midway through a block. A solitary closing delimiter
// before the next heading also belongs to the preceding text.
function leadingFence(lines: string[]) {
  for (let i = 0; i < lines.length; i++) {
    if (isHeading(lines[i])) break;
    const marker = fence(lines[i]);
    if (marker) {
      const next = lines.slice(i + 1).find(line => line.trim());
      return i > 0 && (!next || isHeading(next)) ? marker : "";
    }
  }
  return "";
}

function openFence(lines: string[]) {
  let active = leadingFence(lines);
  for (const line of lines) {
    if (heading.test(line)) active = "";
    const marker = fence(line);
    if (marker && (!active || marker === active)) active = active ? "" : marker;
  }
  return active;
}

function unfinished(line: string) {
  const text = line.trimEnd();
  return !!text && !isHeading(line) && !fence(line) && !/[。！？.!?；;：:…][”’」』）)]?$/.test(text)
    && (/[一-龥，、,‐-]$/.test(text) || text.length >= 35 || line.startsWith("    "));
}

// Earlier imports saved the first 40 characters of every fragment as its
// title. Only repair that exact pattern, without rewriting library records.
export function pdfReadingTitle(cards: PdfCard[], card: PdfCard & { title: string; summary: string },
  readBody: (id: number) => string, knownIndex = -1) {
  const first = card.summary.split("\n", 1)[0];
  let pos = location(card.trail);
  if (!pos || !first || isHeading(first) || (pos.page === 1 && pos.part === 1)
    || Array.from(first.trimStart()).slice(0, 40).join("") !== card.title) return card.title;
  let index = cards[knownIndex]?.id===card.id?knownIndex:cards.findIndex(c => c.id === card.id);
  for (let step = 0; step < 8 && index > 0; step++) {
    const prev = cards[--index];
    const before = location(prev.trail);
    if (!before || prev.name !== card.name || prev.rss || prev.dismissed || !consecutive(before, pos)) break;
    let lines: string[];
    try {
      lines = readBody(prev.id).split("\n");
    } catch {
      break;
    }
    if (before.page !== pos.page && !openFence(lines) && !unfinished(lines[lines.length - 1])
      && !(step === 0 && leadingFence(card.summary.split("\n")))) break;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (isHeading(lines[i])) return heading.exec(lines[i])?.[2] ?? lines[i].trim();
    }
    pos = before;
  }
  return card.title;
}

// Only the displayed text is joined. The database, original-page verification,
// marks and navigation continue to refer to the individual physical cards.
export function pdfSection(cards: PdfCard[], card: PdfCard, body: string,
  readBody: (id: number) => string, limit = 32000, knownIndex = -1) {
  let text = body;
  let pos = location(card.trail);
  const first = pos?.page;
  let index = cards[knownIndex]?.id===card.id?knownIndex:-1;
  for (let step = 0; pos && step < 16 && text.length < limit; step++) {
    const lines = text.split("\n");
    const tail = lines[lines.length - 1];
    const marker = openFence(lines);
    const samePage = pos.part < pos.total;
    if (!samePage && !marker && !unfinished(tail)) break;
    if (index < 0) index = cards.findIndex(c => c.id === card.id);
    const next = cards[index + 1];
    if (index < 0 || !next || next.name !== card.name || next.rss || next.dismissed) break;
    const after = location(next.trail);
    if (!after || !consecutive(pos, after)) break;
    let more: string;
    try {
      more = readBody(next.id);
    } catch {
      // A stale neighbour must not prevent reading the current card.
      break;
    }
    const prefix: string[] = [];
    let stop = false;
    for (const line of more.split("\n")) {
      // A heading is a hard boundary, even if the previous page lost a closing fence.
      if (isHeading(line) || (!marker && !samePage && fence(line))) { stop = true; break; }
      prefix.push(line);
      if (marker && fence(line) === marker) { stop = true; break; }
    }
    const continuation = prefix.join("\n").trimEnd();
    if (!continuation.trim()) break;
    const splitWord = /[一-龥]$/.test(text) && /^[一-龥]/.test(continuation)
      || samePage && !marker && /[a-zA-Z]$/.test(text) && /^[a-z]/.test(continuation);
    const join = splitWord ? "" : "\n";
    const room = limit - text.length - join.length;
    if (room <= 0) break;
    const chunk = continuation.slice(0, room).replace(/[\uD800-\uDBFF]$/, "");
    if (!chunk.trim()) break;
    text += join + chunk;
    pos = after;
    index++;
    if (stop) break;
  }
  return { text, first, last: pos?.page };
}

// Color common triple-quoted strings and comments without parsing commands.
// Group adjacent lines so a long example remains a single selectable text.
export function pdfCodeSpans(text:string) {
  const spans:{tone:"quote"|"comment"|"plain";text:string}[]=[];
  let quote="";
  for(const line of text.split("\n")) {
    const marker=fence(line);
    const quoted=marker==="'''" || marker==='"""';
    const tone=quote || quoted ? "quote" : /^\s*#+(?:\s|$)/.test(line) ? "comment" : "plain";
    const last=spans[spans.length-1];
    if(last) last.text+="\n";
    if(last && !line) continue;
    if(last?.tone===tone) last.text+=line;
    else spans.push({tone,text:line});
    if(quoted && (!quote || marker===quote)) quote=quote?"":marker;
  }
  return spans;
}

// All content stays inert. Keep wrapped lines in the same block even when the
// PDF switches between Latin monospace and a proportional Chinese fallback font.
export function pdfRuns(text: string, title: string, chapter = false) {
  const runs: Run[] = [];
  const lines = text.split("\n");
  let active = leadingFence(lines);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (heading.test(line)) active = "";
    const marker = fence(line);
    const inside = !!active || !!marker;
    if (marker && (!active || marker === active)) active = active ? "" : marker;
    const match = !inside && heading.exec(line);
    if (!i && lines.length > 1) {
      const label = match ? match[2] : line;
      if (match && label === title || chapter && label.replace(/\s/g, "") === title.replace(/\s/g, "")) continue;
    }
    const last = runs[runs.length - 1];
    // A proportional CJK fallback can lose indentation anywhere in a code
    // paragraph, including on its last line. Keep the original line breaks.
    if (!line.trim() && last && !inside) {
      // The separator already in the source belongs to the preceding run.
      // Keep empty lines in a single selectable code block, even at EOF.
      if (last.kind !== "item" && last.kind !== "table" &&
        (last.kind !== "body" || !lines[i+1]?.startsWith("　"))) last.text += "\n";
      continue;
    }
    const previous = lines[i - 1] ?? "";
    const wrapped = !match && last?.kind === "code" && !isHeading(line) && !fence(previous)
      && ((line.length < 20 && lines[i + 1]?.startsWith("    "))
        || (/^[一-龥，。、；：！？]/.test(line) && /[一-龥，、]$/.test(previous.trimEnd())
          && previous.trim().length >= 12));
    const cells = line.split("\t");
    if (!inside && !match && !line.startsWith("    ") && cells.length>=2 && cells.length<=12) {
      if(last?.kind==="table" && previous.trim() && last.text.split("\n",1)[0].split("\t").length===cells.length)
        last.text+="\n"+line;
      else runs.push({kind:"table",text:line});
      continue;
    }
    const item = !inside && !match && !line.startsWith("    ") && listItem.exec(line);
    if (item) {
      runs.push({kind:"item",bullet:item[1].trim(),text:item[2]});
      continue;
    }
    const kind = inside || wrapped || line.startsWith("    ") ? "code"
      : match ? match[1] === "#" ? "title" : "heading" : "body";
    const content = match ? match[2] : kind === "code" ? line.replace(/^    /, "") : line;
    if (kind==="body" && content.startsWith("　")) runs.push({kind,text:content});
    else if (kind==="body" && last && (last.kind==="body" || last.kind==="item") &&
      previous.trim() && !last.text.endsWith("\n") && !/^\s/.test(content) && unfinished(previous) &&
      (last.kind==="item" || previous.trim().length>=20 || last.text.startsWith("　"))) {
      last.text+=joinWrap(last.text,content)+content;
    }
    else if (last && last.kind === kind && (kind === "body" || kind === "code")) last.text += "\n" + content;
    else runs.push({ kind, text: content });
  }
  return runs;
}
