import { tr } from "../i18n";
import type { Notebook } from "feedlearn-native";
import { decodeShelf, type Shelf } from "../../../shared/library";

export type { Shelf };
export function readShelf(db: Notebook): Shelf {
  return decodeShelf(db.index(), tr("笔记索引不完整"));
}
