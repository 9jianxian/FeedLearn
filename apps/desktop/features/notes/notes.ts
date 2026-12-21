import { createSelection } from "../selection";
import { batch, computed, signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read } from "../native";

type NoteInfo = {
  id: number; revision: number; name: string; root: string | null; relative: string | null;
  active: number; archived: number; favorites: number;
};

export function createNotes(db: Notebook, host: {
  overlay: () => string; show: () => void; guard: (run: () => void) => void;
  afterRemoval: (names: Set<string>) => void; choose: (mode: "file", name: string) => void;
  close: () => void; openArchives: (name: string) => void; openFolders: () => void;
  pick: (expected?:string) => Promise<void>;
}) {
  const { overlay, guard, afterRemoval, choose, close, openArchives, openFolders, pick } = host;
  const imports = signal<NoteInfo[]>([]);
  const noteFilter = signal<"all" | "file" | "folder">("all");
  const noteQuery = signal("");
  const deleting = signal<NoteInfo[]>([]);
  const filteredNotes = computed(() => {
    const type = noteFilter();
    const text = noteQuery().trim().toLowerCase();
    return imports().filter(n => (type === "all" || (type === "folder") === !!n.root) &&
      (!text || (n.name + " " + (n.root ?? "") + " " + (n.relative ?? "")).toLowerCase().includes(text)));
  });
  const ids = computed(() => filteredNotes().map(n => n.id));
  const selection = createSelection(ids);
  const checkedNotes = selection.checked;
  function clear() {
    deleting.set([]);
    imports.set([]);
    checkedNotes.set(new Set());
    noteQuery.set("");
    noteFilter.set("all");
  }
  function openNotes() {
    if (overlay()) return;
    guard(() => {
      imports.set(read<NoteInfo[]>(db.notes()));
      host.show();
    });
  }
  function deleteNotes() {
    const list = deleting();
    if (!list.length || overlay() !== "notes") return;
    guard(() => {
      read(db.removeNotes(JSON.stringify(list)));
      afterRemoval(new Set(list.map(n => n.name)));
      batch(() => {
        imports.set(read<NoteInfo[]>(db.notes()));
        checkedNotes.set(new Set());
        deleting.set([]);
        noteQuery.set("");
        noteFilter.set("all");
      });
    });
  }
  return {
    clear,
    open: openNotes, imports, query: noteQuery, filter: noteFilter, filtered: filteredNotes,
    checked: checkedNotes, select: selection.toggle, deleting, remove: deleteNotes,
    allChecked: selection.all, toggleAll: selection.toggleAll,
    confirm: () => deleting.set(imports().filter(n => checkedNotes().has(n.id))),
    read: (note: NoteInfo) => choose("file", note.name),
    archive: (name = "") => { close(); openArchives(name); },
    folders: () => { close(); openFolders(); },
    update: (name:string) => { close(); void pick(name); },
    pick: () => { close(); void pick(); },
  };
}
