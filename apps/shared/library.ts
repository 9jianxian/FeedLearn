// Single TS representation of feedlearn_core::IndexShelf on desktop and mobile.
export type Card = {
  id: number;
  name: string;
  sample: boolean;
  rss: boolean;
  title: string;
  summary: string;
  trail: string;
  favorite: boolean;
  mastered: boolean;
  later: boolean;
  dismissed: boolean;
  lastRead: number | null;
};
export type ReviewCounts = {
  added: number;
  modified: number;
  unchanged: number;
  restored: number;
  toArchive: number;
  conflicts: number;
};

export const read = <T>(json: string): T => {
  const result = JSON.parse(json);
  if (result.error) throw new Error(result.error);
  return result.value;
};

export type Shelf = { cards: Card[]; current: number | null };
// Compact bridge payload: documents [id,name,sample], cards
// [id,documentId,title,trail,flags,lastRead]. Flags: favorite=1, mastered=2, dismissed=4, later=8.
type IndexShelf = {
  documents: [number, string, boolean][];
  subscriptions: number[];
  cards: [number, number, string, string, number, number | null][];
  current: number | null;
};

export function decodeShelf(raw: string, incomplete = "笔记索引不完整"): Shelf {
  // Startup needs identities and states for every card, but only the card on
  // screen needs its Markdown summary. Keep the rest out of the first frame.
  const index = read<IndexShelf>(raw);
  const feeds = new Set(index.subscriptions);
  const documents = new Map(index.documents.map((document) => [document[0], document] as const));
  const shelf: Shelf = {
    current: index.current,
    cards: index.cards.map(([id, documentId, title, trail, flags, lastRead]) => {
      const document = documents.get(documentId);
      if (!document) throw new Error(incomplete);
      return {
        id,
        name: document[1],
        sample: document[2],
        rss: feeds.has(documentId),
        title,
        summary: "",
        trail,
        favorite: (flags & 1) !== 0,
        mastered: (flags & 2) !== 0,
        later: (flags & 8) !== 0,
        dismissed: (flags & 4) !== 0,
        lastRead,
      };
    }),
  };
  return shelf;
}
