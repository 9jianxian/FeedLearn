import type { Card } from "../../reader";

type Entry = Pick<Card, "id" | "name" | "title" | "trail" | "dismissed" | "rss">;
export type Node = { key: string; title: string; id?: number; children: Node[] };

type Source = { name: string; count: number };
export type Folder = { path: string; title: string; children: Map<string, Folder>; files: Source[] };

// Folder imports store "label [root_id]/relative/path". Keep that identity
// for navigation, including after moving a portable library to another drive.
export function sourceTree(sources: Source[]) {
  const root: Folder = { path: "", title: "", children: new Map(), files: [] };
  const labels = new Map<string, Folder>();
  for (const file of sources) {
    let parent = root;
    if (/^[^/]+ \[\d+\]\//.test(file.name)) {
      for (const part of file.name.split("/").slice(0, -1)) {
        let folder = parent.children.get(part);
        if (!folder) {
          const path = parent.path ? parent.path + "/" + part : part;
          folder = { path, title: part, children: new Map(), files: [] };
          if (parent === root) {
            const label = part.replace(/ \[\d+\]$/, "");
            const prior = labels.get(label);
            if (prior) prior.title = prior.path;
            else { folder.title = label; labels.set(label, folder); }
          }
          parent.children.set(part, folder);
        }
        parent = folder;
      }
    }
    parent.files.push(file);
  }
  return root;
}

export function supportsOutline(name: string) {
  return /\.(pdf|md|markdown)$/i.test(name);
}

// Reuse only the immediately preceding branch. Identical headings in different
// places must remain independently navigable, even when they share a name.
export function noteTree(cards: Entry[], name: string, reveal?: number): Node[] {
  const roots: Node[] = [];
  const pdf = /\.pdf$/i.test(name);
  const numbered = new Map<string, Node>();
  for (const card of cards) {
    if (card.name !== name || card.rss || (card.dismissed && card.id !== reveal)) continue;
    const trail = pdf ? /^PDF · 第 \d+(?:–\d+)? 页 · 章节 \/ (.+)$/.exec(card.trail)?.[1] : card.trail;
    const path = trail ? trail.split(" / ", pdf ? 24 : 6) : [];
    let level = roots;
    for (let depth = 0; depth < path.length; depth++) {
      const title = path[depth];
      let parent = level[level.length - 1];
      if (!parent || parent.title !== title) {
        parent = { key: "group-" + card.id + "-" + depth, title, children: [] };
        level.push(parent);
      }
      level = parent.children;
    }
    const item: Node = { key: "card-" + card.id, title: card.title, id: card.id, children: [] };
    // Old PDF imports only kept the printed section number. Use an existing
    // numbered parent when available, never invent a title or a jump target.
    if (pdf && !path.length) {
      const code = /^(\d+(?:\.\d+)*)(?=[.、,，\s一-龥]|$)/.exec(card.title)?.[1];
      if (code) {
        const dot = code.lastIndexOf(".");
        if (dot >= 0) level = numbered.get(code.slice(0, dot))?.children ?? roots;
        else numbered.clear();
        numbered.set(code, item);
      }
    }
    level.push(item);
  }
  return roots;
}

// Synthetic headings point at their first readable child. Folded rows keep
// the complete range so scrolling still locates the active branch.
export function outlineRows(nodes:Node[],indices:Map<number,number>,closed:Set<string>){
  type Row={key:string;title:string;start:number;end:number;depth:number;branch:boolean;folded:boolean};
  const rows:Row[]=[];
  function walk(list:Node[],depth:number){
    for(const node of list){
      const branch=node.children.length>0,folded=branch&&closed.has(node.key);
      const index=node.id===undefined?undefined:indices.get(node.id);
      const row={key:node.key,title:node.title,start:index??-1,end:index??-1,depth,branch,folded};
      rows.push(row);
      if(!branch)continue;
      const first=rows.length;
      walk(node.children,depth+1);
      if(index===undefined)row.start=rows[first].start;
      if(folded){
        row.end=rows[rows.length-1].end;
        rows.length=first;
      }
    }
  }
  walk(nodes,0);
  return rows;
}
