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
  pick: () => Promise<void>;
}) {
  const { overlay, guard, afterRemoval, choose, close, openArchives, openFolders, pick } = host;
  const imports = signal<NoteInfo[]>([]);
  const noteFilter = signal<"all" | "file" | "folder">("all");
  const noteQuery = signal("");
  const checkedNotes = signal(new Set<number>());
  const deleting = signal<NoteInfo[]>([]);
  const filteredNotes = computed(() => {
    const type = noteFilter();
    const text = noteQuery().trim().toLowerCase();
    return imports().filter(n => (type === "all" || (type === "folder") === !!n.root) &&
      (!text || (n.name + " " + (n.root ?? "") + " " + (n.relative ?? "")).toLowerCase().includes(text)));
  });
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
  function selectNote(id: number) {
    const next = new Set(checkedNotes());
    if (next.has(id)) next.delete(id); else next.add(id);
    checkedNotes.set(next);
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
  const allChecked = computed(() => filteredNotes().length > 0 && filteredNotes().every(n => checkedNotes().has(n.id)));
  return {
    clear,
    open: openNotes, imports, query: noteQuery, filter: noteFilter, filtered: filteredNotes,
    checked: checkedNotes, select: selectNote, deleting, remove: deleteNotes, allChecked,
    toggleAll: () => {
      const next = new Set(checkedNotes());
      for (const n of filteredNotes()) {
        if (allChecked()) next.delete(n.id); else next.add(n.id);
      }
      checkedNotes.set(next);
    },
    confirm: () => deleting.set(imports().filter(n => checkedNotes().has(n.id))),
    read: (note: NoteInfo) => choose("file", note.name),
    archive: (name = "") => { close(); openArchives(name); },
    folders: () => { close(); openFolders(); },
    pick: () => { close(); void pick(); },
  };
}
